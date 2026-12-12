/**
 * Protocol-level multiplayer E2E: four independent Socket.IO clients play a complete match
 * against the real production server process (the same `node apps/server/dist/main.js` the
 * visual test uses), with no browser and no WebGL. One client drops its connection mid-match and
 * must get its seat and a fresh snapshot back with its token. Every received payload is checked
 * for hidden information.
 *
 * This separates "does multiplayer work" from "does the 3D client render and accept clicks":
 * the four-browser test in fourPlayers.spec.ts still covers the latter.
 */
import { expect, test } from '@playwright/test';
import { io, type Socket } from 'socket.io-client';
import type { Ack, GameUpdate, RoomView, SessionInfo } from '@jade/game-protocol';
import type { LegalAction, PlayerView } from '@jade/game-engine';

const NAMES = ['Ann', 'Bo', 'Cy', 'Di'];

class ProtocolClient {
  socket!: Socket;
  session: SessionInfo | null = null;
  room: RoomView | null = null;
  view: PlayerView | null = null;
  deadline: GameUpdate['deadline'] = null;
  readonly received: { event: string; payload: unknown }[] = [];
  /** Last action sent and its acknowledgement (diagnostics). */
  last: { type: string; version: number; ack: string } | null = null;
  readonly ackErrors: string[] = [];
  private waiters: (() => void)[] = [];
  private seq = 0;

  constructor(
    readonly name: string,
    private readonly url: string,
  ) {}

  connect(token?: string): Promise<void> {
    this.session = null;
    this.socket = io(this.url, { auth: { token, name: this.name }, transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.onAny((event: string, payload: unknown) => {
      this.received.push({ event, payload });
      if (event === 'session:info') this.session = payload as SessionInfo;
      if (event === 'room:state') this.room = payload as RoomView;
      if (event === 'game:update' || event === 'game:snapshot') {
        const u = payload as GameUpdate;
        if (!this.view || u.version >= this.view.version || u.matchId !== this.view.matchId) {
          this.view = u.view;
          this.deadline = u.deadline;
        }
      }
      const w = this.waiters;
      this.waiters = [];
      w.forEach((f) => f());
    });
    return this.until(() => this.session !== null, 'session:info');
  }

  until(pred: () => boolean, what: string, ms = 15_000): Promise<void> {
    if (pred()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: timeout waiting for ${what} (${JSON.stringify(this.describe())})`)), ms);
      const check = () => {
        if (pred()) {
          clearTimeout(t);
          resolve();
        } else this.waiters.push(check);
      };
      this.waiters.push(check);
    });
  }

  call<T = unknown>(event: string, payload: unknown = {}): Promise<Ack<T>> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`${this.name}: no ack for ${event}`)), 10_000);
      this.socket.emit(event, payload, (a: Ack<T>) => {
        clearTimeout(t);
        if (!a.ok) this.ackErrors.push(`${event}: ${a.error.code}`);
        resolve(a);
      });
    });
  }

  async ok<T = unknown>(event: string, payload: unknown = {}): Promise<T> {
    const a = await this.call<T>(event, payload);
    if (!a.ok) throw new Error(`${this.name}: ${event} failed: ${a.error.code} ${a.error.message}`);
    return a.data;
  }

  legal(type: LegalAction['type']): LegalAction | undefined {
    return this.view?.legal.find((l) => l.type === type);
  }

  async act(type: string, payload: unknown = {}): Promise<boolean> {
    const v = this.view!;
    const a = await this.call<{ version: number }>('game:action', {
      matchId: v.matchId,
      actionId: `e2e-${this.name}-${++this.seq}-${Math.random().toString(36).slice(2, 8)}`,
      expectedStateVersion: v.version,
      actionType: type,
      actionPayload: payload,
    });
    this.last = { type, version: v.version, ack: a.ok ? 'ok' : a.error.code };
    return a.ok;
  }

  /** The same fixed policy as the browser bots: win if possible, else discard right-most / pass / continue. */
  async step(): Promise<boolean> {
    const v = this.view;
    if (!v) return false;
    if (this.legal('CLAIM_WIN')) return this.act('CLAIM_WIN');
    if (v.phase.type === 'selfAction' && v.phase.seat === v.viewer) {
      const d = this.legal('DISCARD_TILE');
      if (d && d.type === 'DISCARD_TILE') return this.act('DISCARD_TILE', { tile: d.tiles[d.tiles.length - 1] });
    }
    if (v.phase.type === 'claimWindow' && v.phase.youMayClaim && !v.phase.youResponded) return this.act('PASS');
    if (v.phase.type === 'handSettled') return (await this.call('game:continue')).ok;
    return false;
  }

  describe() {
    const v = this.view;
    return {
      name: this.name,
      connected: this.socket?.connected ?? false,
      seat: v?.viewer ?? null,
      version: v?.version ?? null,
      hand: v?.handNumber ?? null,
      phase: v?.phase.type ?? null,
      phaseSeat: v && 'seat' in v.phase ? v.phase.seat : null,
      legal: v?.legal.map((l) => l.type) ?? [],
      deadline: this.deadline ? { kind: this.deadline.kind, seat: this.deadline.seat, remainingMs: this.deadline.at - Date.now() } : null,
      last: this.last,
      ackErrors: this.ackErrors.slice(-5),
    };
  }
}

const REVEAL = new Set(['handEnded', 'handSettled', 'matchOver']);

function assertNoLeaks(c: ProtocolClient) {
  for (const { event, payload } of c.received) {
    expect(JSON.stringify(payload), `${c.name}: ${event} mentions internal fields`).not.toMatch(/"(wall|wallOrder|seed|options|responses|eligible|privateTo|tokenHash)":/);
    if (event !== 'game:update' && event !== 'game:snapshot') continue;
    const u = payload as GameUpdate;
    const me = u.view.viewer;
    const reveal = REVEAL.has(u.view.phase.type);
    const outcome = u.view.phase.type === 'handEnded' ? u.view.phase.outcome : u.view.lastSettlement?.outcome;
    const winner = reveal && outcome?.type === 'win' ? outcome.winner : null;
    for (const s of u.view.seats) if (s.seat !== me && s.seat !== winner) expect(s.hand, `${c.name}: seat ${s.seat} hand visible (${event})`).toBeNull();
    for (const e of u.events) if (e.type === 'tileDrawn' && e.seat !== me) expect(e.tile, `${c.name}: another seat's draw visible`).toBeNull();
  }
}

test('four protocol clients play a complete match through the real server (no WebGL)', async ({ baseURL }, info) => {
  const cs = NAMES.map((n) => new ProtocolClient(n, baseURL!));
  await Promise.all(cs.map((c) => c.connect()));
  const [host, ...guests] = cs as [ProtocolClient, ...ProtocolClient[]];

  // Same settings the menu sends by default.
  const room = await host.ok<RoomView>('room:create', { settings: { rounds: 1, claimTimeoutMs: 15_000 } });
  for (const g of guests) await g.ok('room:join', { code: room.code });
  for (const c of cs) await c.until(() => c.room?.seats.filter((s) => s.playerId).length === 4, 'all seated');
  for (const c of cs) await c.ok('room:ready', { ready: true });
  await Promise.all(cs.map((c) => c.until(() => c.view !== null, 'first game update')));

  const started = Date.now();
  const hands: { hand: number; at: number }[] = [];
  let reconnected = false;
  const deadline = Date.now() + 150_000;
  try {
    while (!cs.every((c) => c.view?.phase.type === 'matchOver')) {
      expect(Date.now(), 'match should finish').toBeLessThan(deadline);
      const h = host.view!.handNumber;
      if (!hands.some((x) => x.hand === h)) hands.push({ hand: h, at: Date.now() - started });

      // Mid-match connection loss: Cy drops and comes back with its token on hand 2.
      if (!reconnected && h === 2) {
        reconnected = true;
        const cy = cs[2]!;
        const seat = cy.view!.viewer;
        const token = cy.session!.token;
        cy.socket.disconnect();
        cy.view = null;
        await cy.connect(token);
        await cy.until(() => cy.view !== null, 'snapshot after reconnect');
        expect(cy.view!.viewer, 'same seat after reconnect').toBe(seat);
        expect(cy.view!.handNumber).toBe(2);
      }

      let acted = false;
      for (const c of cs) acted = (await c.step()) || acted;
      if (!acted) await new Promise((r) => setTimeout(r, 100));
    }
  } catch (e) {
    await info.attach('protocol-diagnostics.json', {
      body: JSON.stringify({ elapsedMs: Date.now() - started, hands, clients: cs.map((c) => c.describe()) }, null, 2),
      contentType: 'application/json',
    });
    throw e;
  }

  console.log(`[protocol] match finished in ${((Date.now() - started) / 1000).toFixed(1)} s; hands first seen at ${JSON.stringify(hands)}`);
  expect(reconnected).toBe(true);
  expect(hands.length).toBeGreaterThanOrEqual(4);
  const scores = host.view!.scores;
  expect(scores.reduce((a, b) => a + b, 0), 'zero-sum scores').toBe(0);
  for (const c of cs) expect(c.view!.scores).toEqual(scores);
  for (const c of cs) assertNoLeaks(c);
  for (const c of cs) c.socket.disconnect();
});
