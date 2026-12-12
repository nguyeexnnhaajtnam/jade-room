/**
 * Multiplayer integration: real Socket.IO server, real clients, real protocol.
 * Covers spec §15 "multiplayer integration" (see docs/testing.md).
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { GameUpdate, RoomView } from '@jade/game-protocol';
import { kindOf, parseKinds } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';
import { buildWall } from '../../../packages/game-engine/test/helpers';
import { assertNoLeaks, Client, fullTable, playStep, startServer, type TestServer } from './harness';

let servers: TestServer[] = [];
let clients: Client[] = [];
afterEach(async () => {
  clients.forEach((c) => c.close());
  clients = [];
  await Promise.all(servers.map((s) => s.close()));
  servers = [];
});

async function server(opts: Parameters<typeof startServer>[0] = {}) {
  const s = await startServer(opts);
  servers.push(s);
  return s;
}
async function table(url: string) {
  const cs = await fullTable(url);
  clients.push(...cs);
  return cs as [Client, Client, Client, Client];
}
async function client(url: string, auth: { token?: string; name?: string } = {}) {
  const c = await Client.connect(url, auth);
  clients.push(c);
  return c;
}
const bySeat = (cs: Client[], seat: number) => cs.find((c) => c.seat === seat)!;
const tileOf = (c: Client, code: string) => {
  const k = parseKinds(code)[0]!;
  const t = c.view!.seats[c.seat]!.hand!.find((id) => kindOf(id) === k);
  if (t === undefined) throw new Error(`${code} not in hand`);
  return t;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Dealer 0 discards Rd: seat 1 can win (Earthly Hand), seat 2 can pong. */
const CLAIM_DEAL = {
  initialDealer: 0 as Seat,
  wall: () =>
    buildWall({
      dealer: 0,
      hands: {
        0: 'Rd 2s3s4s5s6s7s8s9s ESWN Gd',
        1: '111m 234m 567m 999m Rd',
        2: 'RdRd 1s 3s 5s 7s 9s 1p 3p 5p 7p 9p E',
        3: '2p 4p 6p 8p 2s 4s 6s 8s 3m 5m 7m S S',
      },
    }),
};

describe('rooms and lobby', () => {
  it('four guests fill a room; a fifth is rejected; the match starts only when all four are ready', async () => {
    const { url } = await server();
    const cs = await Promise.all(['Ann', 'Bo', 'Cy', 'Di'].map((name) => client(url, { name })));
    const [a, b, c, d] = cs as [Client, Client, Client, Client];
    const room = await a.ok<RoomView>('room:create', { settings: { rounds: 1 } });
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/);
    expect(room.hostPlayerId).toBe(a.session.playerId);
    expect((await b.call('room:join', { code: 'nope' })).ok).toBe(false);
    expect(await b.call('room:join', { code: 'ZZZZZZ' })).toMatchObject({ ok: false, error: { code: 'ROOM_NOT_FOUND' } });
    for (const x of [b, c, d]) await x.ok('room:join', { code: room.code });
    await a.until(() => a.room?.seats.every((s) => s.playerId) ?? false, 'four seated');
    expect(new Set(a.room!.seats.map((s) => s.character)).size).toBe(4);

    expect(await b.call('room:seat', { seat: 0 })).toMatchObject({ ok: false, error: { code: 'SEAT_TAKEN' } });
    expect(await b.call('room:character', { character: a.room!.seats[0]!.character })).toMatchObject({ ok: false, error: { code: 'CHARACTER_TAKEN' } });
    expect(await b.call('room:kick', { seat: 2 })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });
    expect(await b.call('room:settings', { settings: { rounds: 2 } })).toMatchObject({ ok: false, error: { code: 'NOT_HOST' } });

    const fifth = await client(url, { name: 'Eve' });
    expect(await fifth.call('room:join', { code: room.code })).toMatchObject({ ok: false, error: { code: 'ROOM_FULL' } });
    expect(await fifth.call('game:action', { nonsense: true })).toMatchObject({ ok: false, error: { code: 'NOT_IN_ROOM' } });

    for (const x of [a, b, c]) await x.ok('room:ready', { ready: true });
    await sleep(50);
    expect(a.room!.status).toBe('lobby');
    expect(a.view).toBeNull();
    await d.ok('room:ready', { ready: true });
    await Promise.all(cs.map((x) => x.until(() => x.view !== null, 'game started')));
    expect(a.room!.status).toBe('playing');
    for (const x of cs) {
      const mine = x.view!.seats[x.seat]!;
      expect(mine.hand!.length).toBe(mine.concealedCount);
      expect(x.view!.seats.filter((s) => s.hand !== null)).toHaveLength(1);
    }
    expect(await fifth.call('room:join', { code: room.code })).toMatchObject({ ok: false, error: { code: 'MATCH_IN_PROGRESS' } });
    expect(await b.call('room:seat', { seat: null })).toMatchObject({ ok: false, error: { code: 'MATCH_IN_PROGRESS' } });
    cs.forEach(assertNoLeaks);
  });

  it('the host can kick before the start; a kicked guest cannot rejoin; host leaving hands over the room', async () => {
    const { url } = await server();
    const a = await client(url, { name: 'Host' });
    const b = await client(url, { name: 'Guest' });
    const c = await client(url, { name: 'Third' });
    const room = await a.ok<RoomView>('room:create');
    await b.ok('room:join', { code: room.code });
    await c.ok('room:join', { code: room.code });
    await a.ok('room:kick', { seat: b.room!.you.seat });
    await b.until(() => b.kicked, 'kicked notice');
    expect(await b.call('room:join', { code: room.code })).toMatchObject({ ok: false, error: { code: 'UNAUTHORIZED' } });
    await a.ok('room:leave');
    await c.until(() => c.room?.hostPlayerId === c.session.playerId, 'host handover');
  });

  it('rejects malformed payloads and rate-limits floods', async () => {
    const { url } = await server({ rateLimit: { capacity: 5, perSecond: 1 } });
    const a = await client(url);
    expect(await a.call('room:create', { settings: { claimTimeoutMs: 1 } })).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(await a.call('session:name', { name: '<script>' })).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    const acks = await Promise.all(Array.from({ length: 10 }, () => a.call('game:sync')));
    expect(acks.filter((x) => !x.ok && x.error.code === 'RATE_LIMITED').length).toBeGreaterThanOrEqual(5);
  });
});

describe('authoritative commands', () => {
  it('rejects out-of-turn, forged, system, malformed, wrong-match and stale commands; duplicates apply once', async () => {
    const { url } = await server({ testDeal: CLAIM_DEAL });
    const cs = await table(url);
    const dealer = bySeat(cs, 0);
    const other = bySeat(cs, 1);
    await dealer.until(() => dealer.view?.phase.type === 'selfAction', 'dealer turn');
    const myHand = dealer.view!.seats[0]!.hand!;
    const notMine = Array.from({ length: 144 }, (_, i) => i).find((t) => !myHand.includes(t))!;

    expect(await other.act('DISCARD_TILE', { tile: other.view!.seats[1]!.hand![0] })).toMatchObject({ ok: false, error: { code: 'NOT_YOUR_TURN' } });
    expect(await dealer.act('DISCARD_TILE', { tile: notMine })).toMatchObject({ ok: false, error: { code: 'ILLEGAL_TILE' } });
    expect(await dealer.act('DISCARD_TILE', { tile: myHand[0], seat: 2 })).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    expect(await dealer.act('SETTLE_HAND')).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    expect(await dealer.act('DRAW_TILE')).toMatchObject({ ok: false, error: { code: 'INVALID_PAYLOAD' } });
    expect(await dealer.call('game:action', { actionType: 'DISCARD_TILE' })).toMatchObject({ ok: false, error: { code: 'BAD_REQUEST' } });
    expect(await dealer.act('DISCARD_TILE', { tile: myHand[0] }, { matchId: 'other' })).toMatchObject({ ok: false, error: { code: 'WRONG_MATCH' } });
    expect(await dealer.act('DISCARD_TILE', { tile: myHand[0] }, { expectedStateVersion: dealer.view!.version + 1 })).toMatchObject({
      ok: false,
      error: { code: 'STALE_VERSION' },
    });

    const before = dealer.view!.version;
    const cmd = dealer.command('DISCARD_TILE', { tile: tileOf(dealer, 'Gd') });
    const [r1, r2] = await Promise.all([dealer.call('game:action', cmd), dealer.call('game:action', cmd)]);
    expect(r1).toEqual(r2);
    expect(r1.ok).toBe(true);
    const r3 = await dealer.call('game:action', cmd); // late retry
    expect(r3).toEqual(r1);
    await other.until(() => (other.view?.seats[0]?.discards.length ?? 0) > 0, 'discard seen');
    expect(other.view!.seats[0]!.discards).toHaveLength(1);
    // A command prepared against the pre-discard state is now stale.
    expect(await other.act('PASS', {}, { expectedStateVersion: before })).toMatchObject({ ok: false, error: { code: 'STALE_VERSION' } });
    cs.forEach(assertNoLeaks);
  });

  for (const order of ['pong-then-win', 'win-then-pong'] as const) {
    it(`claims resolve by rule priority, not arrival order (${order}); responses stay private`, async () => {
      const { url } = await server({ testDeal: CLAIM_DEAL });
      const cs = await table(url);
      const [s0, s1, s2, s3] = [0, 1, 2, 3].map((s) => bySeat(cs, s)) as [Client, Client, Client, Client];
      await s0.until(() => s0.view?.phase.type === 'selfAction', 'dealer turn');
      const dr = await s0.act("DISCARD_TILE", { tile: tileOf(s0, "Rd") });
      expect(dr, JSON.stringify(dr)).toMatchObject({ ok: true });
      await Promise.all(cs.map((c) => c.until(() => c.view?.phase.type === 'claimWindow', 'claim window')));
      expect(s1.legal('CLAIM_WIN')).toBeTruthy();
      expect(s2.legal('CLAIM_PONG')).toBeTruthy();
      expect(s3.view!.legal).toEqual([]);
      expect(await s3.act('CLAIM_PONG')).toMatchObject({ ok: false, error: { code: 'NOT_ELIGIBLE' } });

      const [first, firstType, second, secondType] = order === 'pong-then-win' ? ([s2, 'CLAIM_PONG', s1, 'CLAIM_WIN'] as const) : ([s1, 'CLAIM_WIN', s2, 'CLAIM_PONG'] as const);
      const counts = cs.map((c) => c.updates.length);
      expect((await first.act(firstType)).ok).toBe(true);
      await sleep(50);
      // Only the responder hears about its own response.
      cs.forEach((c, i) => expect(c.updates.length - counts[i]!).toBe(c === first ? 1 : 0));
      expect(first.view!.phase).toMatchObject({ type: 'claimWindow', youResponded: true });
      // The second claimant's command is based on the shared (older) version: still accepted.
      expect((await second.act(secondType)).ok).toBe(true);
      await Promise.all(cs.map((c) => c.until(() => c.view?.phase.type === 'handSettled', 'hand settled')));
      const st = s0.view!.lastSettlement!;
      expect(st.outcome).toMatchObject({ type: 'win', winner: 1, payer: 0, method: 'discard' });
      expect(st.deltas.reduce((x, y) => x + y, 0)).toBe(0);
      expect(s2.view!.seats[1]!.hand).not.toBeNull(); // winner's hand revealed
      expect(s2.view!.seats[0]!.hand).toBeNull(); // others stay hidden
      cs.forEach(assertNoLeaks);
    });
  }

  it('turn and claim deadlines apply the fixed timeout policy (no bots, never claims)', async () => {
    const { url } = await server({ testDeal: CLAIM_DEAL, timeScale: 0.01 });
    const cs = await table(url);
    const s0 = bySeat(cs, 0);
    const s1 = bySeat(cs, 1);
    await s0.until(() => s0.view?.phase.type === 'selfAction', 'dealer turn');
    expect(s0.updates.at(-1)!.deadline).toMatchObject({ kind: 'turn', seat: 0 });
    // Nobody acts: the dealer's turn times out with the fixed policy (a discard).
    await s1.until(() => (s1.view?.seats[0]?.discards.length ?? 0) === 1, 'timed-out discard', 5000);
  });

  it('an unanswered claim window times out as passes: an available win is never taken for the player', async () => {
    const { url } = await server({ testDeal: CLAIM_DEAL, timeScale: 0.01 });
    const cs = await table(url);
    const s0 = bySeat(cs, 0);
    const s1 = bySeat(cs, 1);
    await s0.until(() => s0.view?.phase.type === 'selfAction', 'dealer turn');
    expect((await s0.act('DISCARD_TILE', { tile: tileOf(s0, 'Rd') })).ok).toBe(true);
    await s1.until(() => s1.view?.phase.type === 'claimWindow', 'claim window');
    expect(s1.updates.at(-1)!.deadline).toMatchObject({ kind: 'claim' });
    await s1.until(() => s1.view?.phase.type === 'selfAction' && s1.view.phase.seat === 1, 'seat 1 turn', 5000);
    expect(s1.updates.some((u) => u.events.some((e) => e.type === 'claimResolved' && e.winner === null))).toBe(true);
    expect(s1.view!.lastSettlement).toBeNull();
  });
});

describe('sessions and reconnection', () => {
  it('reconnects with the session token mid-claim-window and receives a personalised snapshot', async () => {
    const { url } = await server({ testDeal: CLAIM_DEAL });
    const cs = await table(url);
    const s0 = bySeat(cs, 0);
    const s1 = bySeat(cs, 1);
    await s0.until(() => s0.view?.phase.type === 'selfAction', 'dealer turn');
    await s0.act('DISCARD_TILE', { tile: tileOf(s0, 'Rd') });
    await s1.until(() => s1.view?.phase.type === 'claimWindow', 'claim window');
    const token = s1.session.token;
    const handBefore = s1.view!.seats[1]!.hand!.slice().sort();
    s1.close();
    await s0.until(() => s0.room?.seats[1]?.connected === false, 'disconnect visible');

    const back = await client(url, { token });
    expect(back.session.playerId).toBe(s1.session.playerId);
    await back.until(() => back.view !== null && back.room !== null, 'snapshot');
    expect(back.received.some((r) => r.event === 'game:snapshot')).toBe(true);
    expect(back.view!.seats[1]!.hand!.slice().sort()).toEqual(handBefore);
    expect(back.legal('CLAIM_WIN')).toBeTruthy();
    await s0.until(() => s0.room?.seats[1]?.connected === true, 'reconnect visible');
    expect((await back.act('CLAIM_WIN')).ok).toBe(true);
    assertNoLeaks(back);
  });

  it('a second tab with the same session replaces the first; a forged token gets a fresh identity', async () => {
    const { url } = await server({ testDeal: CLAIM_DEAL });
    const cs = await table(url);
    const s0 = bySeat(cs, 0);
    const tab2 = await client(url, { token: s0.session.token });
    await s0.until(() => s0.replaced, 'replaced notice');
    await tab2.until(() => tab2.view !== null, 'snapshot in new tab');
    await s0.until(() => !s0.socket.connected, 'old tab disconnected');
    expect((await tab2.act('DISCARD_TILE', { tile: tileOf(tab2, 'Gd') })).ok).toBe(true);

    const forged = await client(url, { token: 'A'.repeat(43) });
    expect(forged.session.playerId).not.toBe(s0.session.playerId);
    expect(await forged.call('room:join', { code: s0.room!.code })).toMatchObject({ ok: false, error: { code: 'MATCH_IN_PROGRESS' } });
    expect(await forged.call('game:sync')).toMatchObject({ ok: false, error: { code: 'NOT_IN_ROOM' } });
  });

  it('after the grace period a disconnected player is marked away and gets short deadlines', async () => {
    const { url } = await server({ testDeal: CLAIM_DEAL, timeScale: 0.01 });
    const cs = await Promise.all(['A', 'B', 'C', 'D'].map((n) => client(url, { name: n })));
    const room = await cs[0]!.ok<RoomView>('room:create', { settings: { turnTimeoutMs: 120000, disconnectGraceMs: 10000 } });
    for (const c of cs.slice(1)) await c.ok('room:join', { code: room.code });
    for (const c of cs) await c.until(() => c.room?.seats.every((s) => s.playerId) ?? false, 'seated');
    for (const c of cs) await c.ok('room:ready', { ready: true });
    await Promise.all(cs.map((c) => c.until(() => c.view !== null, 'started')));
    const s0 = bySeat(cs, 0);
    const s2 = bySeat(cs, 2);
    const t0 = Date.now();
    s0.close();
    await s2.until(() => s2.room?.seats[0]?.away === true, 'away');
    await s2.until(() => (s2.view?.seats[0]?.discards.length ?? 0) > 0, 'auto discard');
    expect(Date.now() - t0).toBeLessThan(1100); // well before the 1200 ms (scaled) turn timeout
  });

  it('recovers rooms and matches after a server restart', async () => {
    const first = await startServer({ testDeal: CLAIM_DEAL });
    const cs = await fullTable(first.url);
    const s0 = bySeat(cs, 0);
    await s0.until(() => s0.view?.phase.type === 'selfAction', 'dealer turn');
    await s0.act('DISCARD_TILE', { tile: tileOf(s0, 'Gd') });
    await Promise.all(cs.map((c) => c.until(() => c.view?.phase.type !== 'selfAction' || c.view.phase.seat !== 0, 'after discard')));
    await sleep(50);
    const saved = cs.map((c) => ({ token: c.session.token, seat: c.seat, version: c.view!.version, hand: c.view!.seats[c.seat]!.hand!.slice().sort() }));
    const maxVersion = Math.max(...saved.map((s) => s.version));
    cs.forEach((c) => c.close());
    await first.close();

    const second = await server({ repo: first.repo, testDeal: CLAIM_DEAL });
    const back = await Promise.all(saved.map((s) => client(second.url, { token: s.token })));
    await Promise.all(back.map((c) => c.until(() => c.view !== null && c.room !== null, 'snapshot after restart')));
    back.forEach((c, i) => {
      expect(c.seat).toBe(saved[i]!.seat);
      expect(c.view!.version).toBe(maxVersion);
      expect(c.view!.seats[c.seat]!.hand!.slice().sort()).toEqual(saved[i]!.hand);
    });
    // Play continues on the recovered state.
    for (let i = 0; i < 20; i++) for (const c of back) await playStep(c);
    expect(Math.max(...back.map((c) => c.view!.version))).toBeGreaterThan(maxVersion);
    back.forEach(assertNoLeaks);
  });
});

describe('complete match through the real protocol', () => {
  it('four clients play a full one-round match to the end', async () => {
    // Each hand: the seat after the dealer holds a hand waiting on Rd and draws it first,
    // so the deal rotates and a one-round match takes four hands.
    const deal = {
      initialDealer: 2 as Seat,
      wall: (_n: number, dealer: Seat) =>
        buildWall({ dealer, hands: { [((dealer + 1) % 4) as Seat]: '111m 234m 567m 999m Rd' }, draws: ['Rd'], seed: _n }),
    };
    const { url } = await server({ testDeal: deal });
    const cs = await table(url);
    const deadline = Date.now() + 60_000;
    let hands = 0;
    while (cs[0].view!.phase.type !== 'matchOver') {
      if (Date.now() > deadline) throw new Error('match did not finish');
      const seen = cs.reduce((n, c) => n + c.received.length, 0);
      let acted = false;
      for (const c of cs) {
        if (c.view?.phase.type === 'handSettled') {
          const r = await c.call('game:continue');
          acted ||= r.ok;
        } else if (await playStep(c)) acted = true;
      }
      if (!acted) await Promise.race(cs.map((c) => c.until(() => cs.reduce((n, x) => n + x.received.length, 0) > seen, 'progress', 3000).catch(() => {})));
      hands = Math.max(hands, cs[0].view!.handNumber);
    }
    await Promise.all(cs.map((c) => c.until(() => c.room?.status === 'finished', 'room finished')));
    expect(hands).toBeGreaterThanOrEqual(4);
    for (const c of cs) {
      expect(c.view!.scores.reduce((a, b) => a + b, 0)).toBe(0);
      expect(c.view!.scores).toEqual(cs[0].view!.scores);
      // Versions never go backwards for any client.
      const vs = c.updates.map((u: GameUpdate) => u.version);
      vs.forEach((v, i) => i > 0 && expect(v).toBeGreaterThanOrEqual(vs[i - 1]!));
      assertNoLeaks(c);
    }
  }, 90_000);
});
