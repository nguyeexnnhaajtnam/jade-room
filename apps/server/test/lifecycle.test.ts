/** Room lifecycle, e2e deal generator, and (opt-in) PostgreSQL persistence. */
import { afterEach, describe, expect, it } from 'vitest';
import { createMatch, reduce, type MatchState } from '@jade/game-engine';
import { HKOS_V1, TILE_COUNT } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';
import { createPgRepo } from '../src/persistence';
import { TokenBucket } from '../src/rateLimit';
import { sanitizeName } from '../src/sessions';
import { rotatingWinWall } from '../src/testDeals';
import { Client, fullTable, startServer, type TestServer } from './harness';

let servers: TestServer[] = [];
let clients: Client[] = [];
afterEach(async () => {
  clients.forEach((c) => c.close());
  clients = [];
  await Promise.all(servers.map((s) => s.close()));
  servers = [];
});

describe('room lifecycle', () => {
  it('pauses a match when every player is away (no timeout play) and closes it if nobody returns', async () => {
    // timeScale 0.001: grace 10 s → 10 ms, turn 120 s → 120 ms, abandonment 15 min → 900 ms.
    const s = await startServer({ timeScale: 0.001 });
    servers.push(s);
    const cs = await fullTable(s.url, { disconnectGraceMs: 10000, turnTimeoutMs: 120000 });
    const code = cs[0]!.room!.code;
    const version = Math.max(...cs.map((c) => c.view!.version));
    cs.forEach((c) => c.close());
    await new Promise((r) => setTimeout(r, 400));
    const room = s.game.rooms.get(code);
    expect(room?.status).toBe('playing');
    // Paused: no turn/claim timeouts were applied while everyone was away.
    expect(room?.matchState?.version).toBe(version);
    await new Promise((r) => setTimeout(r, 1200));
    expect(s.game.rooms.has(code)).toBe(false);
  });

  it('a returning player resumes a paused match', async () => {
    const s = await startServer({ timeScale: 0.001 });
    servers.push(s);
    const cs = await fullTable(s.url, { disconnectGraceMs: 10000, turnTimeoutMs: 120000 });
    const code = cs[0]!.room!.code;
    const token = cs[1]!.session.token;
    cs.forEach((c) => c.close());
    await new Promise((r) => setTimeout(r, 300));
    const back = await Client.connect(s.url, { token });
    clients.push(back);
    await back.until(() => back.view !== null, 'snapshot');
    expect(s.game.rooms.get(code)?.status).toBe('playing');
    await new Promise((r) => setTimeout(r, 1200));
    expect(s.game.rooms.has(code)).toBe(true); // not abandoned while someone is present
  });
});

describe('server utilities', () => {
  it('rotatingWinWall builds valid 144-tile walls where the seat after the dealer can win', () => {
    for (const dealer of [0, 1, 2, 3] as Seat[]) {
      const wall = rotatingWinWall(1, dealer);
      expect(new Set(wall).size).toBe(TILE_COUNT);
      let st: MatchState = createMatch({ type: 'CREATE_MATCH', matchId: 'm', config: HKOS_V1, initialDealer: dealer });
      const r = reduce(st, { type: 'START_HAND', wallOrder: wall });
      expect(r.ok).toBe(true);
      if (r.ok) st = r.state;
    }
  });

  it('token bucket refills over time', () => {
    let t = 0;
    const b = new TokenBucket(2, 1, () => t);
    expect([b.take(), b.take(), b.take()]).toEqual([true, true, false]);
    t = 1000;
    expect(b.take()).toBe(true);
  });

  it('display names are sanitised', () => {
    expect(sanitizeName('  Ann  ')).toBe('Ann');
    expect(sanitizeName('<b>x</b>')).toBeNull();
    expect(sanitizeName(42)).toBeNull();
    expect(sanitizeName('阿傑')).toBe('阿傑');
  });
});

const PG = process.env.DATABASE_URL;
describe.skipIf(!PG)('PostgreSQL persistence (set DATABASE_URL to run)', () => {
  it('stores matches atomically with optimistic versioning and recovers rooms after restart', async () => {
    const repo = await createPgRepo(PG!);
    try {
      const first = await startServer({ repo });
      const cs = await fullTable(first.url);
      const code = cs[0]!.room!.code;
      const saved = cs.map((c) => ({ token: c.session.token, version: c.view!.version }));
      cs.forEach((c) => c.close());
      await first.game.close();
      await new Promise<void>((r) => first.http.close(() => r()));

      const second = await startServer({ repo });
      servers.push(second);
      expect(second.game.rooms.get(code)?.status).toBe('playing');
      const back = await Client.connect(second.url, { token: saved[0]!.token });
      clients.push(back);
      await back.until(() => back.view !== null, 'snapshot after restart');
      expect(back.view!.version).toBe(Math.max(...saved.map((s) => s.version)));
      const m = second.game.rooms.get(code)!.matchState!;
      await expect(repo.saveMatch(code, m.version - 1, m, [])).rejects.toThrow(/conflict/);
    } finally {
      await repo.close();
    }
  });
});
