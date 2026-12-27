/**
 * Network session, room and match state for the UI. The server is authoritative:
 * this store only mirrors what it sends and forwards player intents as commands.
 */
import { withRoomParam } from './roomUrl';
import { io, type Socket } from 'socket.io-client';
import { create } from 'zustand';
import type {
  Ack,
  CharacterId,
  ClientToServer,
  GameUpdate,
  PlayerActionType,
  ProtocolError,
  RoomSettings,
  RoomView,
  ServerToClient,
  SessionInfo,
} from '@jade/game-protocol';
import { gameEvents } from '../stores/events';
import { useGameStore } from '../stores/gameStore';
import { useInteractionStore } from '../stores/interactionStore';
import { DRAW_AFTER_DISCARD_MS, visualState } from '../stores/visualStore';
import { handCenter } from '../mahjong/layout';
import { cuesFor, type Cue } from './director';
import { toTableModel } from './tableModel';

const TOKEN_KEY = 'jade.session.v1';
const NAME_KEY = 'jade.name.v1';

export type ConnectionStatus = 'idle' | 'connecting' | 'online' | 'offline' | 'replaced';

export interface NetState {
  status: ConnectionStatus;
  session: SessionInfo | null;
  room: RoomView | null;
  update: GameUpdate | null;
  /** serverTime − Date.now(), for deadline countdowns. */
  clockOffset: number;
  error: ProtocolError | null;
  notice: string | null;
  busy: boolean;
}

interface NetActions {
  connect(): void;
  createRoom(settings?: Partial<RoomSettings>): Promise<boolean>;
  joinRoom(code: string): Promise<boolean>;
  leaveRoom(): Promise<void>;
  takeSeat(seat: number | null): Promise<boolean>;
  setCharacter(c: CharacterId): Promise<boolean>;
  setReady(ready: boolean): Promise<boolean>;
  kick(seat: number): Promise<boolean>;
  updateSettings(s: Partial<RoomSettings>): Promise<boolean>;
  rename(name: string): Promise<boolean>;
  act(type: PlayerActionType, payload?: Record<string, unknown>): Promise<boolean>;
  continueNext(): Promise<boolean>;
  resync(): Promise<void>;
  clearError(): void;
}

let socket: Socket<ServerToClient, ClientToServer> | null = null;
let actionCounter = 0;

const storage = {
  get(k: string) {
    try {
      return localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set(k: string, v: string) {
    try {
      localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

function newActionId(): string {
  const rnd = crypto.getRandomValues(new Uint32Array(2));
  return `c${Date.now().toString(36)}-${(++actionCounter).toString(36)}-${rnd[0]!.toString(36)}${rnd[1]!.toString(36)}`;
}

function call<T>(event: keyof ClientToServer, payload: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    if (!socket || !socket.connected) return resolve({ ok: false, error: { code: 'INTERNAL', message: 'not connected' } });
    (socket.timeout(10_000).emit as (e: string, p: unknown, cb: (err: Error | null, a: Ack<T>) => void) => void)(event, payload, (err, a) => {
      resolve(err ? { ok: false, error: { code: 'INTERNAL', message: 'server did not answer' } } : a);
    });
  });
}

/** Draw cues wait for the previous discard to be seen; anything newer for that seat cancels them. */
let drawsFrom = 0;
const queuedDraws = new Map<number, number>();

function cancelQueuedDraw(seat: number): void {
  window.clearTimeout(queuedDraws.get(seat));
  queuedDraws.delete(seat);
}

function playCues(cues: readonly Cue[]) {
  for (const c of cues) {
    switch (c.type) {
      case 'animate':
        cancelQueuedDraw(c.seat);
        if (c.clip === 'draw' && drawsFrom > performance.now()) break; // played by 'drawn' below
        gameEvents.emit({ type: 'animate', seat: c.seat, clip: c.clip });
        break;
      case 'drawn': {
        if (useGameStore.getState().table.active) visualState.draws.set(c.seat, { startMs: Math.max(performance.now(), drawsFrom) });
        const wait = drawsFrom - performance.now();
        if (wait <= 0) gameEvents.emit({ type: 'tileDrawn', seat: c.seat });
        else {
          queuedDraws.set(
            c.seat,
            window.setTimeout(() => {
              queuedDraws.delete(c.seat);
              gameEvents.emit({ type: 'animate', seat: c.seat, clip: 'draw' });
              gameEvents.emit({ type: 'tileDrawn', seat: c.seat });
            }, wait),
          );
        }
        break;
      }
      case 'discarded': {
        visualState.draws.delete(c.seat);
        const own = c.seat === 0 ? visualState.handTransforms.get(c.tileId) : undefined;
        const from = own?.pos ?? handCenter(c.seat);
        const fromQuat = own?.quat ?? ([0, 0, 0, 1] as const);
        visualState.addFlight({ tileId: c.tileId, from, fromQuat, startMs: performance.now() });
        visualState.lastDiscardId = c.tileId;
        drawsFrom = performance.now() + DRAW_AFTER_DISCARD_MS;
        gameEvents.emit({ type: 'tileDiscarded', seat: c.seat });
        break;
      }
      case 'meld':
        gameEvents.emit({ type: 'meld', seat: c.seat });
        break;
      case 'result':
        gameEvents.emit({ type: 'handResult', won: c.won });
        break;
    }
  }
}

export const useNetStore = create<NetState & NetActions>((set, get) => {
  /** Applies an authoritative update; `live` updates also drive animation cues. */
  const apply = (u: GameUpdate, live: boolean) => {
    const cur = get().update;
    if (cur && cur.matchId === u.matchId && u.version < cur.version) return; // reordered/stale delivery
    if (!live) {
      visualState.clear();
      for (const seat of [...queuedDraws.keys()]) cancelQueuedDraw(seat);
    }
    if (live && u.view.viewer !== null) playCues(cuesFor(u.events, u.view.viewer));
    set({ update: u, clockOffset: u.serverTime - Date.now() });
    useGameStore.getState().setTable(toTableModel(u.view));
  };

  const fail = (e: ProtocolError) => {
    set({ error: e });
    return false;
  };

  const roomCall = async (event: keyof ClientToServer, payload: unknown): Promise<boolean> => {
    set({ busy: true });
    const a = await call<RoomView>(event, payload);
    set({ busy: false });
    if (!a.ok) return fail(a.error);
    if (a.data && typeof a.data === 'object' && 'code' in a.data) set({ room: a.data, error: null });
    return true;
  };

  return {
    status: 'idle',
    session: null,
    room: null,
    update: null,
    clockOffset: 0,
    error: null,
    notice: null,
    busy: false,

    connect() {
      if (socket) return;
      set({ status: 'connecting' });
      const url = (import.meta.env?.VITE_SERVER_URL as string | undefined) || undefined;
      const s: Socket<ServerToClient, ClientToServer> = url
        ? io(url, { auth: (cb) => cb({ token: storage.get(TOKEN_KEY), name: storage.get(NAME_KEY) }), transports: ['websocket', 'polling'] })
        : io({ auth: (cb) => cb({ token: storage.get(TOKEN_KEY), name: storage.get(NAME_KEY) }), transports: ['websocket', 'polling'] });
      socket = s;
      s.on('connect', () => set({ status: 'online', notice: null }));
      s.on('disconnect', (reason) => {
        if (get().status === 'replaced') return;
        set({ status: 'offline' });
        // Server-initiated disconnects are not retried automatically by Socket.IO.
        if (reason === 'io server disconnect') setTimeout(() => s.connect(), 1000);
      });
      s.on('connect_error', () => set({ status: 'offline' }));
      s.on('session:info', (info) => {
        storage.set(TOKEN_KEY, info.token);
        storage.set(NAME_KEY, info.name);
        set({ session: info });
        // Invite link: /?room=CODE joins automatically once the session exists.
        const code = new URLSearchParams(location.search).get('room');
        if (code && !get().room) void get().joinRoom(code.toUpperCase());
      });
      s.on('room:state', (room) => {
        const prev = get().room;
        set({ room });
        if (prev && prev.matchId !== room.matchId && room.matchId === null) {
          set({ update: null });
          useGameStore.getState().setTable(toTableModel(null));
        }
      });
      s.on('game:update', (u) => apply(u, true));
      s.on('game:snapshot', (u) => apply(u, false));
      s.on('session:replaced', () => {
        set({ status: 'replaced', notice: 'This seat was opened in another tab or device.' });
        s.disconnect();
      });
      s.on('room:kicked', () => {
        set({ room: null, update: null, notice: 'The host removed you from the room.' });
        useGameStore.getState().setTable(toTableModel(null));
      });
    },

    async createRoom(settings) {
      return roomCall('room:create', { settings });
    },
    async joinRoom(code) {
      const ok = await roomCall('room:join', { code });
      if (ok) history.replaceState(null, '', `${location.pathname}${withRoomParam(location.search, code)}`);
      return ok;
    },
    async leaveRoom() {
      await call('room:leave', {});
      set({ room: null, update: null });
      useGameStore.getState().setTable(toTableModel(null));
      history.replaceState(null, '', `${location.pathname}${withRoomParam(location.search, null)}`);
    },
    takeSeat: (seat) => roomCall('room:seat', { seat }),
    setCharacter: (character) => roomCall('room:character', { character }),
    setReady: (ready) => roomCall('room:ready', { ready }),
    kick: (seat) => roomCall('room:kick', { seat }),
    updateSettings: (settings) => roomCall('room:settings', { settings }),
    async rename(name) {
      const a = await call<SessionInfo>('session:name', { name });
      if (!a.ok) return fail(a.error);
      storage.set(NAME_KEY, a.data.name);
      set({ session: a.data, error: null });
      return true;
    },

    async act(type, payload = {}) {
      const u = get().update;
      if (!u) return false;
      set({ busy: true });
      const a = await call<{ version: number }>('game:action', {
        matchId: u.matchId,
        actionId: newActionId(),
        expectedStateVersion: u.view.version,
        actionType: type,
        actionPayload: payload,
      });
      set({ busy: false });
      if (!a.ok) {
        if (a.error.code === 'STALE_VERSION' || a.error.code === 'WRONG_PHASE') await get().resync();
        return fail(a.error);
      }
      useInteractionStore.getState().clearSelection();
      set({ error: null });
      return true;
    },

    async continueNext() {
      const a = await call('game:continue', {});
      return a.ok ? true : fail(a.error);
    },

    async resync() {
      const a = await call<GameUpdate>('game:sync', {});
      if (a.ok) apply(a.data, false);
    },

    clearError() {
      set({ error: null });
    },
  };
});

/** Remaining ms until a server deadline, using the measured clock offset. */
export function remainingMs(at: number, offset: number, now = Date.now()): number {
  return Math.max(0, at - (now + offset));
}
