/**
 * One private room: lobby (seats, characters, ready) and the authoritative match.
 * Every mutation runs through `run()`, a per-room serial queue, so commands, timers and
 * (dis)connections are applied one at a time in arrival order at the server. Socket.IO
 * is not referenced here: output goes through the Transport interface.
 */
import { randomUUID } from 'node:crypto';
import {
  automaticAction,
  createMatch,
  projectEvent,
  projectState,
  reduce,
  timeoutAction,
  type GameAction,
  type GameEvent,
  type MatchState,
} from '@jade/game-engine';
import { GameCommand, parseAction, type Ack, type CharacterId, type Deadline, type ErrorCode, type GameUpdate, type RoomSettings, type RoomView, type ServerToClient } from '@jade/game-protocol';
import { HKOS_V1, TILE_COUNT } from '@jade/rules-hkos';
import { shuffled, type Rng, type Seat } from '@jade/shared';
import type { ActionLogEntry, Repo, StoredRoom } from './persistence';

export const CHARACTERS: readonly CharacterId[] = ['youngster', 'uncle', 'lady', 'boss'];
/** Deadline used for a seat that stayed disconnected past the grace period (ruleset §13). */
export const AWAY_DEADLINE_MS = 2000;
/** A match whose four players are all away is paused, then closed after this long (ms, scaled). */
export const ABANDON_AFTER_MS = 15 * 60_000;
const PROCESSED_LIMIT = 256;

export class RoomError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface Transport {
  emit<E extends keyof ServerToClient>(playerId: string, event: E, ...args: Parameters<ServerToClient[E]>): void;
  /** The room no longer holds this player (kick, leave, cleanup). */
  detach(playerId: string, code: string): void;
}

export interface RoomDeps {
  readonly repo: Repo;
  readonly transport: Transport;
  readonly rng: Rng;
  readonly now: () => number;
  /** Multiplies every product-setting duration (tests use < 1). */
  readonly timeScale: number;
  readonly onClosed: (code: string) => void;
  readonly log: (msg: string, extra?: Record<string, unknown>) => void;
  /** Tests only: fixed deals. Production uses the CSPRNG for the dealer and every wall. */
  readonly testDeal?: { readonly initialDealer: Seat; readonly wall: (handNumber: number, dealer: Seat) => number[] | undefined };
}

interface Member {
  playerId: string;
  name: string;
  seat: Seat | null;
  character: CharacterId | null;
  ready: boolean;
  connected: boolean;
  /** Disconnected past the grace period (or left during a match). */
  away: boolean;
}

interface RoomData {
  readonly hostPlayerId: string;
  readonly settings: RoomSettings;
  readonly members: readonly Omit<Member, 'connected'>[];
  readonly matchId: string | null;
  readonly decisionVersion: number;
  readonly processed: readonly [string, Ack<{ version: number }>][];
  readonly kicked: readonly string[];
}

interface ActiveDeadline extends Deadline {
  readonly token: object;
}

export class Room {
  status: 'lobby' | 'playing' | 'finished' = 'lobby';
  hostPlayerId: string;
  settings: RoomSettings;
  readonly members = new Map<string, Member>();
  private match: MatchState | null = null;
  /** Lowest expectedStateVersion still accepted: the version that opened the current decision. */
  private decisionVersion = 0;
  private readonly processed = new Map<string, Ack<{ version: number }>>();
  private readonly kicked = new Set<string>();
  private readonly continueVotes = new Set<Seat>();
  private deadline: ActiveDeadline | null = null;
  private deadlineTimer: NodeJS.Timeout | null = null;
  private abandonTimer: NodeJS.Timeout | null = null;
  private readonly graceTimers = new Map<string, NodeJS.Timeout>();
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(
    readonly code: string,
    host: { playerId: string; name: string },
    settings: RoomSettings,
    private readonly deps: RoomDeps,
  ) {
    this.hostPlayerId = host.playerId;
    this.settings = settings;
  }

  // ---------------------------------------------------------------- infrastructure

  /** Serialises all work on this room. */
  run<T>(fn: () => Promise<T> | T): Promise<T> {
    const p = this.queue.then(() => (this.closed ? Promise.reject(new RoomError('ROOM_NOT_FOUND', 'room closed')) : fn()));
    this.queue = p.catch(() => undefined);
    return p;
  }

  private ms(v: number) {
    return Math.max(1, Math.round(v * this.deps.timeScale));
  }

  get matchState(): MatchState | null {
    return this.match;
  }

  seatOf(playerId: string): Seat | null {
    return this.members.get(playerId)?.seat ?? null;
  }

  private seated(): Member[] {
    return [...this.members.values()].filter((m) => m.seat !== null).sort((a, b) => a.seat! - b.seat!);
  }

  private memberAt(seat: Seat): Member | undefined {
    return [...this.members.values()].find((m) => m.seat === seat);
  }

  private data(): RoomData {
    return {
      hostPlayerId: this.hostPlayerId,
      settings: this.settings,
      members: [...this.members.values()].map(({ connected: _c, ...m }) => m),
      matchId: this.match?.matchId ?? null,
      decisionVersion: this.decisionVersion,
      processed: [...this.processed.entries()],
      kicked: [...this.kicked],
    };
  }

  private async persist() {
    await this.deps.repo.saveRoom({ code: this.code, status: this.status, data: this.data() });
  }

  /** Rebuilds a room after a server restart. Everyone starts disconnected with a fresh grace period. */
  static restore(stored: StoredRoom, match: MatchState | null, deps: RoomDeps): Room {
    const d = stored.data as RoomData;
    const host = d.members.find((m) => m.playerId === d.hostPlayerId) ?? d.members[0];
    const room = new Room(stored.code, { playerId: host?.playerId ?? d.hostPlayerId, name: host?.name ?? '' }, d.settings, deps);
    room.hostPlayerId = d.hostPlayerId;
    room.status = stored.status;
    for (const m of d.members) room.members.set(m.playerId, { ...m, connected: false, ready: stored.status === 'lobby' ? false : m.ready });
    for (const [k, v] of d.processed) room.processed.set(k, v);
    for (const k of d.kicked) room.kicked.add(k);
    room.decisionVersion = d.decisionVersion;
    if (match && d.matchId === match.matchId) room.match = match;
    if (room.status === 'playing' && !room.match) room.status = 'finished';
    for (const m of room.members.values()) room.startGrace(m.playerId);
    if (room.match) room.scheduleDeadline(true);
    return room;
  }

  close() {
    this.closed = true;
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    if (this.abandonTimer) clearTimeout(this.abandonTimer);
    for (const t of this.graceTimers.values()) clearTimeout(t);
    this.graceTimers.clear();
    this.deadline = null;
  }

  // ---------------------------------------------------------------- views

  view(playerId: string): RoomView {
    const seats = ([0, 1, 2, 3] as Seat[]).map((seat) => {
      const m = this.memberAt(seat);
      return {
        seat,
        playerId: m?.playerId ?? null,
        name: m?.name ?? null,
        character: m?.character ?? null,
        ready: m?.ready ?? false,
        connected: m?.connected ?? false,
        away: m?.away ?? false,
      };
    });
    return {
      code: this.code,
      hostPlayerId: this.hostPlayerId,
      status: this.status,
      settings: this.settings,
      seats,
      unseated: [...this.members.values()].filter((m) => m.seat === null).map((m) => ({ playerId: m.playerId, name: m.name, connected: m.connected })),
      matchId: this.match?.matchId ?? null,
      you: { playerId, seat: this.seatOf(playerId) },
    };
  }

  private broadcastRoom() {
    for (const m of this.members.values()) if (m.connected) this.deps.transport.emit(m.playerId, 'room:state', this.view(m.playerId));
  }

  private publicDeadline(): Deadline | null {
    if (!this.deadline) return null;
    const { kind, at, seat } = this.deadline;
    return { kind, at, seat };
  }

  /** Personalised authoritative update for one seat. */
  gameUpdate(seat: Seat | null, events: readonly GameEvent[]): GameUpdate {
    const m = this.match!;
    return {
      matchId: m.matchId,
      version: m.version,
      events: events.map((e) => projectEvent(e, seat)),
      view: projectState(m, seat),
      deadline: this.publicDeadline(),
      serverTime: this.deps.now(),
    };
  }

  // ---------------------------------------------------------------- lobby commands

  private requireMember(playerId: string): Member {
    const m = this.members.get(playerId);
    if (!m) throw new RoomError('NOT_IN_ROOM', 'you are not in this room');
    return m;
  }

  private requireLobby() {
    if (this.status !== 'lobby') throw new RoomError('MATCH_IN_PROGRESS', 'the match has already started');
  }

  /** Join, or re-attach an existing member (reconnect / second device via the same session). */
  async join(playerId: string, name: string): Promise<RoomView> {
    const existing = this.members.get(playerId);
    if (existing) {
      await this.connect(playerId);
      return this.view(playerId);
    }
    if (this.kicked.has(playerId)) throw new RoomError('UNAUTHORIZED', 'you were removed from this room');
    this.requireLobby();
    if (this.members.size >= 4) throw new RoomError('ROOM_FULL', 'room is full');
    const seat = ([0, 1, 2, 3] as Seat[]).find((s) => !this.memberAt(s)) ?? null;
    const used = new Set([...this.members.values()].map((m) => m.character));
    const character = CHARACTERS.find((c) => !used.has(c)) ?? null;
    this.members.set(playerId, { playerId, name, seat, character, ready: false, connected: true, away: false });
    await this.persist();
    this.broadcastRoom();
    return this.view(playerId);
  }

  async leave(playerId: string): Promise<void> {
    const m = this.requireMember(playerId);
    if (this.status === 'playing') {
      // A seat is never abandoned mid-match: the player is treated as away (fixed timeout
      // policy) and can come back with the room code. No bot takes the seat.
      m.connected = false;
      m.away = true;
      this.clearGrace(playerId);
      await this.persist();
      this.scheduleDeadline(false);
      this.broadcastRoom();
      this.deps.transport.detach(playerId, this.code);
      return;
    }
    await this.removeMember(playerId);
  }

  private async removeMember(playerId: string) {
    this.members.delete(playerId);
    this.clearGrace(playerId);
    this.deps.transport.detach(playerId, this.code);
    if (this.members.size === 0) {
      await this.destroy();
      return;
    }
    if (this.hostPlayerId === playerId) {
      const next = [...this.members.values()].find((m) => m.connected) ?? [...this.members.values()][0]!;
      this.hostPlayerId = next.playerId;
    }
    await this.persist();
    this.broadcastRoom();
  }

  private async destroy() {
    this.close();
    await this.deps.repo.deleteRoom(this.code);
    this.deps.onClosed(this.code);
  }

  async takeSeat(playerId: string, seat: Seat | null): Promise<RoomView> {
    const m = this.requireMember(playerId);
    this.requireLobby();
    if (seat !== null) {
      const holder = this.memberAt(seat);
      if (holder && holder !== m) throw new RoomError('SEAT_TAKEN', 'seat is taken');
    }
    m.seat = seat;
    m.ready = false;
    await this.persist();
    this.broadcastRoom();
    return this.view(playerId);
  }

  async setCharacter(playerId: string, character: CharacterId): Promise<RoomView> {
    const m = this.requireMember(playerId);
    this.requireLobby();
    if ([...this.members.values()].some((o) => o !== m && o.character === character)) throw new RoomError('CHARACTER_TAKEN', 'character is taken');
    m.character = character;
    m.ready = false;
    await this.persist();
    this.broadcastRoom();
    return this.view(playerId);
  }

  async setReady(playerId: string, ready: boolean): Promise<RoomView> {
    const m = this.requireMember(playerId);
    this.requireLobby();
    if (ready && (m.seat === null || m.character === null)) throw new RoomError('NOT_SEATED', 'take a seat and a character first');
    m.ready = ready;
    await this.persist();
    const seated = this.seated();
    if (seated.length === 4 && seated.every((s) => s.ready && s.connected)) await this.startMatch();
    else this.broadcastRoom();
    return this.view(playerId);
  }

  async kick(playerId: string, seat: Seat): Promise<RoomView> {
    this.requireMember(playerId);
    if (playerId !== this.hostPlayerId) throw new RoomError('NOT_HOST', 'only the host can do that');
    this.requireLobby();
    const target = this.memberAt(seat);
    if (!target || target.playerId === playerId) throw new RoomError('BAD_REQUEST', 'no other player in that seat');
    this.kicked.add(target.playerId);
    this.deps.transport.emit(target.playerId, 'room:kicked');
    await this.removeMember(target.playerId);
    return this.view(playerId);
  }

  async updateSettings(playerId: string, patch: Partial<RoomSettings>): Promise<RoomView> {
    this.requireMember(playerId);
    if (playerId !== this.hostPlayerId) throw new RoomError('NOT_HOST', 'only the host can do that');
    this.requireLobby();
    this.settings = { ...this.settings, ...patch };
    for (const m of this.members.values()) m.ready = false;
    await this.persist();
    this.broadcastRoom();
    return this.view(playerId);
  }

  async rename(playerId: string, name: string) {
    const m = this.members.get(playerId);
    if (!m) return;
    m.name = name;
    await this.persist();
    this.broadcastRoom();
  }

  // ---------------------------------------------------------------- connection lifecycle

  async connect(playerId: string) {
    const m = this.members.get(playerId);
    if (!m) return;
    this.clearGrace(playerId);
    const wasPaused = this.status === 'playing' && this.allAway();
    m.connected = true;
    m.away = false;
    if (this.abandonTimer) {
      clearTimeout(this.abandonTimer);
      this.abandonTimer = null;
    }
    await this.persist();
    if (wasPaused) this.scheduleDeadline(true);
    this.broadcastRoom();
    if (this.match && m.seat !== null) this.deps.transport.emit(playerId, 'game:snapshot', this.gameUpdate(m.seat, []));
  }

  async disconnect(playerId: string) {
    const m = this.members.get(playerId);
    if (!m || !m.connected) return;
    m.connected = false;
    if (this.status === 'lobby') m.ready = false;
    await this.persist();
    this.startGrace(playerId);
    this.broadcastRoom();
  }

  private startGrace(playerId: string) {
    this.clearGrace(playerId);
    const t = setTimeout(() => {
      this.graceTimers.delete(playerId);
      void this.run(() => this.graceExpired(playerId)).catch((e) => this.deps.log('grace error', { err: String(e) }));
    }, this.ms(this.settings.disconnectGraceMs));
    t.unref?.();
    this.graceTimers.set(playerId, t);
  }

  private clearGrace(playerId: string) {
    const t = this.graceTimers.get(playerId);
    if (t) clearTimeout(t);
    this.graceTimers.delete(playerId);
  }

  private async graceExpired(playerId: string) {
    const m = this.members.get(playerId);
    if (!m || m.connected) return;
    if (this.status === 'playing') {
      m.away = true;
      await this.persist();
      this.scheduleDeadline(false);
      this.broadcastRoom();
    } else {
      // Lobby and finished rooms: the guest is removed; the room closes when empty.
      await this.removeMember(playerId);
    }
  }

  // ---------------------------------------------------------------- match

  private async startMatch() {
    const config = { ...HKOS_V1, rounds: this.settings.rounds };
    const create: GameAction = { type: 'CREATE_MATCH', matchId: randomUUID(), config, initialDealer: this.deps.testDeal?.initialDealer ?? (this.deps.rng.int(4) as Seat) };
    const s0 = createMatch(create);
    const log: ActionLogEntry[] = [{ version: s0.version, action: create, actor: null }];
    const events: GameEvent[] = [];
    const s1 = this.applyOrThrow(s0, { type: 'START_HAND', wallOrder: this.newWall(1, s0.dealer) }, null, log, events);
    const s2 = this.runAutomatic(s1, log, events);
    this.status = 'playing';
    await this.commit(null, s2, log, events, false);
    this.deps.log('match started', { room: this.code, matchId: s2.matchId });
  }

  private newWall(handNumber: number, dealer: Seat): number[] {
    const fixed = this.deps.testDeal?.wall(handNumber, dealer);
    if (fixed) return fixed;
    return shuffled(
      Array.from({ length: TILE_COUNT }, (_, i) => i),
      this.deps.rng,
    );
  }

  private applyOrThrow(state: MatchState, action: GameAction, actor: string | null, log: ActionLogEntry[], events: GameEvent[]): MatchState {
    const r = reduce(state, action);
    if (!r.ok) throw new RoomError(r.error.code, r.error.message);
    log.push({ version: r.state.version, action, actor });
    events.push(...r.events);
    return r.state;
  }

  private runAutomatic(state: MatchState, log: ActionLogEntry[], events: GameEvent[]): MatchState {
    let s = state;
    for (let a = automaticAction(s); a; a = automaticAction(s)) s = this.applyOrThrow(s, a, null, log, events);
    return s;
  }

  /**
   * Persists then publishes. The in-memory state only changes after the durable write
   * succeeds, so a failed write leaves the room exactly as it was.
   * `privateTo`: claim responses that did not close the window are acknowledged only to
   * the responder, so other players cannot learn who has answered.
   */
  private async commit(prevVersion: number | null, next: MatchState, log: ActionLogEntry[], events: GameEvent[], privateToActor: string | false) {
    await this.deps.repo.saveMatch(this.code, prevVersion, next, log);
    const prevPhase = this.match?.phase.type;
    this.match = next;
    if (!privateToActor) this.decisionVersion = next.version;
    if (next.phase.type === 'handSettled' && prevPhase !== 'handSettled') this.continueVotes.clear();
    if (next.phase.type === 'matchOver') this.status = 'finished';
    await this.persist();
    this.scheduleDeadline(!privateToActor);
    for (const m of this.seated()) {
      if (!m.connected) continue;
      if (privateToActor && m.playerId !== privateToActor) continue;
      this.deps.transport.emit(m.playerId, 'game:update', this.gameUpdate(m.seat, events));
    }
    if (prevPhase !== next.phase.type && (next.phase.type === 'matchOver' || !prevPhase)) this.broadcastRoom();
  }

  async gameAction(playerId: string, raw: unknown): Promise<Ack<{ version: number }>> {
    const parsed = GameCommand.safeParse(raw);
    if (!parsed.success) return fail('BAD_REQUEST', 'malformed command');
    const cmd = parsed.data;
    const member = this.requireMember(playerId);
    const key = `${playerId}:${cmd.actionId}`;
    const cached = this.processed.get(key);
    if (cached) return cached; // idempotent retry: same answer, no second application
    const result = await this.applyCommand(member, cmd).catch((e: unknown) => {
      if (e instanceof RoomError) return fail(e.code, e.message);
      this.deps.log('action failed', { room: this.code, err: String(e) });
      return fail('INTERNAL', 'internal error');
    });
    if (result.ok || result.error.code !== 'INTERNAL') {
      this.processed.set(key, result);
      if (this.processed.size > PROCESSED_LIMIT) this.processed.delete(this.processed.keys().next().value!);
    }
    return result;
  }

  private async applyCommand(member: Member, cmd: GameCommand): Promise<Ack<{ version: number }>> {
    const state = this.match;
    if (!state) return fail('NO_MATCH', 'no match in progress');
    if (cmd.matchId !== state.matchId) return fail('WRONG_MATCH', 'command is for another match');
    if (member.seat === null) return fail('NOT_SEATED', 'you are not seated');
    if (cmd.expectedStateVersion > state.version || cmd.expectedStateVersion < this.decisionVersion)
      return fail('STALE_VERSION', `state is at version ${state.version}; resync`);
    const pa = parseAction(cmd);
    if (!pa.ok) return fail('INVALID_PAYLOAD', pa.message);
    const action = { ...pa.action, seat: member.seat } as GameAction;
    const r = reduce(state, action);
    if (!r.ok) return fail(r.error.code, r.error.message);
    const log: ActionLogEntry[] = [{ version: r.state.version, action, actor: member.playerId }];
    const events: GameEvent[] = [...r.events];
    const next = this.runAutomatic(r.state, log, events);
    await this.commit(state.version, next, log, events, events.length === 0 ? member.playerId : false);
    return { ok: true, data: { version: next.version } };
  }

  sync(playerId: string): GameUpdate {
    const m = this.requireMember(playerId);
    if (!this.match) throw new RoomError('NO_MATCH', 'no match in progress');
    return this.gameUpdate(m.seat, []);
  }

  async continueNext(playerId: string) {
    const m = this.requireMember(playerId);
    if (!this.match || this.match.phase.type !== 'handSettled' || m.seat === null) throw new RoomError('WRONG_PHASE', 'nothing to continue');
    this.continueVotes.add(m.seat);
    const present = this.seated().filter((s) => s.connected && !s.away);
    if (present.every((s) => this.continueVotes.has(s.seat!))) await this.systemAction({ type: 'START_NEXT_HAND', wallOrder: this.newWall(this.match!.handNumber + 1, this.match!.dealer) });
  }

  private async systemAction(action: GameAction) {
    const state = this.match!;
    const log: ActionLogEntry[] = [];
    const events: GameEvent[] = [];
    const s1 = this.applyOrThrow(state, action, null, log, events);
    const next = this.runAutomatic(s1, log, events);
    await this.commit(state.version, next, log, events, false);
  }

  // ---------------------------------------------------------------- deadlines

  private allAway(): boolean {
    const seated = this.seated();
    return seated.length > 0 && seated.every((m) => m.away);
  }

  /** Everyone has gone: pause the match (no timeout play) and close the room if nobody returns. */
  private pauseIfAbandoned(): boolean {
    if (this.status !== 'playing' || !this.allAway()) return false;
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    this.deadline = null;
    if (!this.abandonTimer) {
      this.abandonTimer = setTimeout(
        () => void this.run(() => this.abandon()).catch((e) => this.deps.log('abandon error', { err: String(e) })),
        this.ms(ABANDON_AFTER_MS),
      );
      this.abandonTimer.unref?.();
    }
    return true;
  }

  private async abandon() {
    this.abandonTimer = null;
    if (!this.allAway()) return;
    this.deps.log('room abandoned', { room: this.code, matchId: this.match?.matchId, version: this.match?.version });
    this.status = 'finished';
    await this.persist();
    for (const pid of [...this.members.keys()]) this.deps.transport.detach(pid, this.code);
    this.close();
    this.deps.onClosed(this.code);
  }

  private isAway(seat: Seat) {
    return this.memberAt(seat)?.away ?? true;
  }

  /**
   * One deadline per room. `reset` starts a new decision; otherwise an existing deadline
   * can only move earlier (e.g. the acting player has just become away).
   */
  private scheduleDeadline(reset: boolean) {
    if (this.pauseIfAbandoned()) return;
    const s = this.match;
    const now = this.deps.now();
    let next: { kind: Deadline['kind']; seat: Seat | null; ms: number } | null = null;
    if (s) {
      const p = s.phase;
      const away = this.ms(AWAY_DEADLINE_MS);
      if (p.type === 'selfAction') next = { kind: 'turn', seat: p.seat, ms: this.isAway(p.seat) ? away : this.ms(this.settings.turnTimeoutMs) };
      else if (p.type === 'claimWindow') {
        const pending = (Object.keys(p.options).map(Number) as Seat[]).filter((seat) => !p.responses[seat]);
        next = { kind: 'claim', seat: null, ms: pending.every((seat) => this.isAway(seat)) ? away : this.ms(this.settings.claimTimeoutMs) };
      } else if (p.type === 'handSettled') next = { kind: 'nextHand', seat: null, ms: this.ms(this.settings.nextHandDelayMs) };
    }
    if (!next) {
      if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
      this.deadline = null;
      return;
    }
    let at = now + next.ms;
    if (!reset && this.deadline && this.deadline.kind === next.kind) {
      if (this.deadline.at <= at) return;
    } else if (!reset && this.deadline) {
      at = Math.min(at, this.deadline.at);
    }
    if (this.deadlineTimer) clearTimeout(this.deadlineTimer);
    const token = {};
    this.deadline = { kind: next.kind, seat: next.seat, at, token };
    this.deadlineTimer = setTimeout(
      () => void this.run(() => this.deadlineExpired(token)).catch((e) => this.deps.log('deadline error', { err: String(e) })),
      Math.max(0, at - now),
    );
    this.deadlineTimer.unref?.();
  }

  private async deadlineExpired(token: object) {
    if (!this.deadline || this.deadline.token !== token || !this.match) return;
    const s = this.match;
    if (s.phase.type === 'handSettled') return this.systemAction({ type: 'START_NEXT_HAND', wallOrder: this.newWall(this.match!.handNumber + 1, this.match!.dealer) });
    const a = timeoutAction(s);
    if (a) await this.systemAction(a);
  }
}

function fail(code: ErrorCode, message: string): { ok: false; error: { code: ErrorCode; message: string } } {
  return { ok: false, error: { code, message } };
}
