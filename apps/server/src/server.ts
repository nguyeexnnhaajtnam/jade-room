/**
 * Socket.IO front door: authenticates guest sessions, rate-limits and validates every
 * inbound message, and routes it into the owning Room's serial queue.
 */
import { randomInt } from 'node:crypto';
import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { z } from 'zod';
import {
  RoomCreate,
  RoomJoin,
  RoomKick,
  RoomSetCharacter,
  RoomSetReady,
  RoomSettings,
  RoomTakeSeat,
  RoomUpdateSettings,
  SetName,
  type Ack,
  type ClientToServer,
  type ServerToClient,
} from '@jade/game-protocol';
import { secureRng, type Rng, type Seat } from '@jade/shared';
import type { Repo } from './persistence';
import { TokenBucket } from './rateLimit';
import { Room, RoomError, type RoomDeps, type Transport } from './room';
import { SessionStore, type Session } from './sessions';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface GameServerOptions {
  readonly repo: Repo;
  readonly rng?: Rng;
  readonly now?: () => number;
  readonly timeScale?: number;
  readonly corsOrigin?: string | string[] | boolean;
  readonly rateLimit?: { capacity: number; perSecond: number };
  readonly log?: (msg: string, extra?: Record<string, unknown>) => void;
  readonly testDeal?: RoomDeps['testDeal'];
}

interface SocketData {
  session: Session;
  token: string;
  replaced?: boolean;
}

type JadeSocket = Socket<ClientToServer, ServerToClient, Record<string, never>, SocketData>;

export interface GameServer {
  readonly io: Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>;
  readonly rooms: ReadonlyMap<string, Room>;
  close(): Promise<void>;
}

export async function createGameServer(http: HttpServer, opts: GameServerOptions): Promise<GameServer> {
  const log = opts.log ?? (() => {});
  const now = opts.now ?? Date.now;
  const sessions = new SessionStore(opts.repo);
  await sessions.load();

  const rooms = new Map<string, Room>();
  const playerRoom = new Map<string, string>();
  const sockets = new Map<string, JadeSocket>();

  const transport: Transport = {
    emit(playerId, event, ...args) {
      const s = sockets.get(playerId);
      if (s) (s.emit as (e: string, ...a: unknown[]) => void)(event, ...args);
    },
    detach(playerId, code) {
      if (playerRoom.get(playerId) === code) playerRoom.delete(playerId);
    },
  };
  const deps: RoomDeps = {
    repo: opts.repo,
    transport,
    rng: opts.rng ?? secureRng(),
    now,
    timeScale: opts.timeScale ?? 1,
    testDeal: opts.testDeal,
    log,
    onClosed: (code) => {
      rooms.delete(code);
      for (const [p, c] of playerRoom) if (c === code) playerRoom.delete(p);
    },
  };

  // ---- restart recovery
  for (const stored of await opts.repo.loadActiveRooms()) {
    const d = stored.data as { matchId: string | null };
    const match = d.matchId ? await opts.repo.loadMatch(d.matchId) : null;
    const room = Room.restore(stored, match, deps);
    rooms.set(room.code, room);
    for (const pid of room.members.keys()) playerRoom.set(pid, room.code);
    log('room restored', { room: room.code, status: room.status, version: match?.version });
  }

  const io = new Server<ClientToServer, ServerToClient, Record<string, never>, SocketData>(http, {
    maxHttpBufferSize: 16 * 1024,
    cors: opts.corsOrigin !== undefined ? { origin: opts.corsOrigin } : undefined,
    serveClient: false,
  });

  io.use((socket, next) => {
    const auth = (socket.handshake.auth ?? {}) as { token?: unknown; name?: unknown };
    sessions
      .authenticate(auth.token, auth.name)
      .then(({ session, token }) => {
        socket.data.session = session;
        socket.data.token = token;
        next();
      })
      .catch((e: unknown) => next(new Error(`auth failed: ${String(e)}`)));
  });

  const newCode = () => {
    for (;;) {
      let c = '';
      for (let i = 0; i < 6; i++) c += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
      if (!rooms.has(c)) return c;
    }
  };

  io.on('connection', (socket) => {
    const { session } = socket.data;
    const pid = session.playerId;
    const bucket = new TokenBucket(opts.rateLimit?.capacity ?? 30, opts.rateLimit?.perSecond ?? 15, now);

    // One live socket per session: a newer tab/device replaces the older one.
    const prev = sockets.get(pid);
    if (prev && prev.id !== socket.id) {
      prev.data.replaced = true;
      prev.emit('session:replaced');
      prev.disconnect(true);
    }
    sockets.set(pid, socket);
    socket.emit('session:info', { playerId: pid, name: session.name, token: socket.data.token });
    const current = playerRoom.get(pid);
    if (current) void rooms.get(current)?.run(() => rooms.get(current)?.connect(pid)).catch(() => {});

    const roomOf = () => {
      const code = playerRoom.get(pid);
      const room = code ? rooms.get(code) : undefined;
      if (!room) throw new RoomError('NOT_IN_ROOM', 'you are not in a room');
      return room;
    };

    /** Rate limit → schema → handler → structured ack. Never throws to Socket.IO. */
    function handle<S extends z.ZodTypeAny, R>(event: keyof ClientToServer, schema: S, fn: (p: z.infer<S>) => Promise<R> | R) {
      (socket.on as (e: string, l: (...a: unknown[]) => void) => void)(event, (payload: unknown, ack: unknown) => {
        const reply = typeof ack === 'function' ? (ack as (a: Ack<R>) => void) : () => {};
        if (!bucket.take()) return reply({ ok: false, error: { code: 'RATE_LIMITED', message: 'slow down' } });
        if (sockets.get(pid) !== socket) return reply({ ok: false, error: { code: 'UNAUTHORIZED', message: 'session moved to another connection' } });
        const parsed = schema.safeParse(payload ?? {});
        if (!parsed.success) return reply({ ok: false, error: { code: 'BAD_REQUEST', message: parsed.error.issues.map((i) => i.message).join('; ') } });
        Promise.resolve()
          .then(() => fn(parsed.data))
          .then(
            (data) => reply({ ok: true, data }),
            (e: unknown) => {
              if (e instanceof RoomError) reply({ ok: false, error: { code: e.code, message: e.message } });
              else {
                log('handler error', { event, err: String(e) });
                reply({ ok: false, error: { code: 'INTERNAL', message: 'internal error' } });
              }
            },
          );
      });
    }

    handle('session:name', SetName, async ({ name }) => {
      await sessions.rename(socket.data.token, name);
      const code = playerRoom.get(pid);
      if (code) await rooms.get(code)?.run(() => rooms.get(code)?.rename(pid, name));
      return { playerId: pid, name: session.name, token: socket.data.token };
    });

    const leaveCurrent = async () => {
      const code = playerRoom.get(pid);
      const room = code ? rooms.get(code) : undefined;
      if (!room) return;
      if (room.status === 'playing' && room.seatOf(pid) !== null) throw new RoomError('MATCH_IN_PROGRESS', 'leave your current match first');
      await room.run(() => room.leave(pid));
    };

    handle('room:create', RoomCreate, async ({ settings }) => {
      await leaveCurrent();
      const code = newCode();
      const room = new Room(code, { playerId: pid, name: session.name }, RoomSettings.parse(settings ?? {}), deps);
      rooms.set(code, room);
      playerRoom.set(pid, code);
      log('room created', { room: code });
      return room.run(() => room.join(pid, session.name));
    });

    handle('room:join', RoomJoin, async ({ code }) => {
      const room = rooms.get(code);
      if (!room) throw new RoomError('ROOM_NOT_FOUND', 'no room with that code');
      if (playerRoom.get(pid) !== code) await leaveCurrent();
      const view = await room.run(() => room.join(pid, session.name));
      playerRoom.set(pid, code);
      return view;
    });

    handle('room:leave', z.object({}).passthrough(), async () => {
      const room = roomOf();
      await room.run(() => room.leave(pid));
      playerRoom.delete(pid);
      return undefined;
    });

    handle('room:seat', RoomTakeSeat, ({ seat }) => {
      const room = roomOf();
      return room.run(() => room.takeSeat(pid, seat as Seat | null));
    });
    handle('room:character', RoomSetCharacter, ({ character }) => {
      const room = roomOf();
      return room.run(() => room.setCharacter(pid, character));
    });
    handle('room:ready', RoomSetReady, ({ ready }) => {
      const room = roomOf();
      return room.run(() => room.setReady(pid, ready));
    });
    handle('room:kick', RoomKick, ({ seat }) => {
      const room = roomOf();
      return room.run(() => room.kick(pid, seat as Seat));
    });
    handle('room:settings', RoomUpdateSettings, ({ settings }) => {
      const room = roomOf();
      return room.run(() => room.updateSettings(pid, settings));
    });

    // Gameplay commands are validated in Room.gameAction (envelope + payload schemas).
    handle('game:action', z.unknown(), async (raw) => {
      const room = roomOf();
      const r = await room.run(() => room.gameAction(pid, raw));
      if (!r.ok) throw new RoomError(r.error.code, r.error.message);
      return r.data;
    });
    handle('game:sync', z.object({}).passthrough(), () => {
      const room = roomOf();
      return room.run(() => room.sync(pid));
    });
    handle('game:continue', z.object({}).passthrough(), async () => {
      const room = roomOf();
      await room.run(() => room.continueNext(pid));
      return undefined;
    });

    socket.on('disconnect', () => {
      if (sockets.get(pid) === socket) sockets.delete(pid);
      if (socket.data.replaced) return;
      const code = playerRoom.get(pid);
      const room = code ? rooms.get(code) : undefined;
      if (room) void room.run(() => room.disconnect(pid)).catch(() => {});
    });
  });

  return {
    io,
    rooms,
    async close() {
      // Let queued room work finish before the caller closes the repository.
      await Promise.all([...rooms.values()].map((r) => r.run(() => undefined).catch(() => undefined)));
      for (const r of rooms.values()) r.close();
      await new Promise<void>((res) => io.close(() => res()));
    },
  };
}
