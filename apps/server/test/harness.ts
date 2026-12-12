/** Real Socket.IO server + real socket.io-client connections over localhost. */
import { createServer, type Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { io as connect, type Socket } from 'socket.io-client';
import { expect } from 'vitest';
import type { Ack, ClientToServer, GameUpdate, RoomView, ServerToClient, SessionInfo } from '@jade/game-protocol';
import type { LegalAction, PlayerView } from '@jade/game-engine';
import { seededRng } from '@jade/shared';
import { MemoryRepo, type Repo } from '../src/persistence';
import { createGameServer, type GameServer, type GameServerOptions } from '../src/server';

export interface TestServer {
  url: string;
  http: HttpServer;
  game: GameServer;
  repo: Repo;
  close(): Promise<void>;
}

export async function startServer(opts: Partial<GameServerOptions> = {}, port = 0): Promise<TestServer> {
  const repo = opts.repo ?? new MemoryRepo();
  const http = createServer();
  const game = await createGameServer(http, { rng: seededRng(42), rateLimit: { capacity: 1000, perSecond: 1000 }, ...opts, repo });
  await new Promise<void>((r) => http.listen(port, '127.0.0.1', r));
  const url = `http://127.0.0.1:${(http.address() as AddressInfo).port}`;
  return {
    url,
    http,
    game,
    repo,
    async close() {
      await game.close();
      await new Promise<void>((r) => http.close(() => r()));
    },
  };
}

let actionSeq = 0;

export class Client {
  readonly socket: Socket<ServerToClient, ClientToServer>;
  session!: SessionInfo;
  room: RoomView | null = null;
  view: PlayerView | null = null;
  readonly updates: GameUpdate[] = [];
  /** Every payload received, for leakage checks. */
  readonly received: { event: string; payload: unknown }[] = [];
  replaced = false;
  kicked = false;
  private waiters: (() => void)[] = [];

  private constructor(url: string, auth: { token?: string; name?: string }) {
    this.socket = connect(url, { auth, transports: ['websocket'], forceNew: true, reconnection: false });
    this.socket.onAny((event: string, payload: unknown) => {
      this.received.push({ event, payload });
      if (event === 'session:info') this.session = payload as SessionInfo;
      if (event === 'room:state') this.room = payload as RoomView;
      if (event === 'game:update' || event === 'game:snapshot') {
        const u = payload as GameUpdate;
        this.updates.push(u);
        if (!this.view || u.version >= this.view.version || u.matchId !== this.view.matchId) this.view = u.view;
      }
      if (event === 'session:replaced') this.replaced = true;
      if (event === 'room:kicked') this.kicked = true;
      const w = this.waiters;
      this.waiters = [];
      w.forEach((f) => f());
    });
  }

  static async connect(url: string, auth: { token?: string; name?: string } = {}): Promise<Client> {
    const c = new Client(url, auth);
    await c.until(() => c.session !== undefined, 'session:info');
    return c;
  }

  get seat(): number {
    const s = this.room?.you.seat;
    if (s === null || s === undefined) throw new Error('not seated');
    return s;
  }

  call<T = unknown>(event: keyof ClientToServer, payload: unknown = {}): Promise<Ack<T>> {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`no ack for ${event}`)), 10_000);
      (this.socket.emit as (e: string, p: unknown, cb: (a: Ack<T>) => void) => void)(event, payload, (a) => {
        clearTimeout(t);
        resolve(a);
      });
    });
  }

  async ok<T = unknown>(event: keyof ClientToServer, payload: unknown = {}): Promise<T> {
    const a = await this.call<T>(event, payload);
    if (!a.ok) throw new Error(`${event} failed: ${a.error.code} ${a.error.message}`);
    return a.data;
  }

  command(actionType: string, actionPayload: unknown = {}, over: Partial<{ actionId: string; expectedStateVersion: number; matchId: string }> = {}) {
    const v = this.view!;
    return {
      matchId: over.matchId ?? v.matchId,
      actionId: over.actionId ?? `act-${String(++actionSeq).padStart(8, "0")}-${Math.random().toString(36).slice(2, 8)}`,
      expectedStateVersion: over.expectedStateVersion ?? v.version,
      actionType,
      actionPayload,
    };
  }

  act(actionType: string, actionPayload: unknown = {}, over: Parameters<Client['command']>[2] = {}) {
    return this.call<{ version: number }>('game:action', this.command(actionType, actionPayload, over));
  }

  legal(type: LegalAction['type']): LegalAction | undefined {
    return this.view?.legal.find((l) => l.type === type);
  }

  /** Resolves when `pred` holds (checked now and after every inbound message). */
  until(pred: () => boolean, what = 'condition', ms = 10_000): Promise<void> {
    if (pred()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${what}`)), ms);
      const check = () => {
        if (pred()) {
          clearTimeout(t);
          resolve();
        } else this.waiters.push(check);
      };
      this.waiters.push(check);
    });
  }

  close() {
    this.socket.disconnect();
  }
}

/** Four guests in one room, seated 0–3 with distinct characters, all ready → match running. */
export async function fullTable(url: string, settings: Record<string, unknown> = {}): Promise<Client[]> {
  const cs = await Promise.all(['Ann', 'Bo', 'Cy', 'Di'].map((name) => Client.connect(url, { name })));
  const room = await cs[0]!.ok<RoomView>('room:create', { settings: { rounds: 1, ...settings } });
  for (const c of cs.slice(1)) await c.ok('room:join', { code: room.code });
  for (const c of cs) await c.until(() => c.room?.seats.filter((s) => s.playerId).length === 4, 'all seated');
  for (const c of cs) await c.ok('room:ready', { ready: true });
  await Promise.all(cs.map((c) => c.until(() => c.view !== null, 'first game update')));
  return cs;
}

const REVEAL = new Set(['handEnded', 'handSettled', 'matchOver']);

/** No payload may expose another seat's concealed tiles, the wall, the seed or other players' options. */
export function assertNoLeaks(c: Client) {
  for (const { event, payload } of c.received) {
    const text = JSON.stringify(payload);
    expect(text, `${event} mentions internal fields`).not.toMatch(/"(wall|wallOrder|seed|options|responses|eligible|privateTo|tokenHash)":/);
    if (event !== 'game:update' && event !== 'game:snapshot') continue;
    const u = payload as GameUpdate;
    const me = u.view.viewer;
    const reveal = REVEAL.has(u.view.phase.type);
    const outcome = u.view.phase.type === 'handEnded' ? u.view.phase.outcome : u.view.lastSettlement?.outcome;
    const winner = reveal && outcome?.type === 'win' ? outcome.winner : null;
    for (const s of u.view.seats) {
      if (s.seat === me) continue;
      if (s.seat !== winner) expect(s.hand, `seat ${s.seat} hand visible to ${me} (${event})`).toBeNull();
      if (!reveal) for (const m of s.melds) if (m.concealed) expect(m.kind).toBeNull();
    }
    if (u.view.phase.type === 'selfAction' && u.view.phase.seat !== me) expect(u.view.phase.drawn).toBeNull();
    const p = u.view.phase;
    const mayAct = (p.type === 'selfAction' && p.seat === me) || (p.type === 'claimWindow' && p.youMayClaim && !p.youResponded);
    if (!mayAct) expect(u.view.legal, `legal actions sent to ${me} outside its decision`).toEqual([]);
    for (const e of u.events) if (e.type === 'tileDrawn' && e.seat !== me) expect(e.tile).toBeNull();
  }
}

/** One decision for a client following a simple fixed policy: win if possible, else discard / pass. */
export async function playStep(c: Client): Promise<boolean> {
  const v = c.view;
  if (!v) return false;
  const win = c.legal('CLAIM_WIN');
  if (win) return (await c.act('CLAIM_WIN')).ok;
  if (v.phase.type === 'selfAction' && v.phase.seat === v.viewer) {
    const d = c.legal('DISCARD_TILE');
    if (d && d.type === 'DISCARD_TILE') return (await c.act('DISCARD_TILE', { tile: d.tiles[d.tiles.length - 1] })).ok;
  }
  if (v.phase.type === 'claimWindow' && v.phase.youMayClaim && !v.phase.youResponded) return (await c.act('PASS')).ok;
  return false;
}
