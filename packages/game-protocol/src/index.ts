/**
 * Client ↔ server protocol (docs/multiplayer-protocol.md). Every inbound message is
 * validated with these Zod schemas before it reaches room or game logic.
 */
import { z } from 'zod';
import type { EventView, PlayerView } from '@jade/game-engine';

export const PROTOCOL_VERSION = 1;

// ---------- identifiers ----------
export const RoomCode = z.string().regex(/^[A-HJ-NP-Z2-9]{6}$/, 'invalid room code');
export const CharacterId = z.enum(['youngster', 'uncle', 'lady', 'boss']);
export type CharacterId = z.infer<typeof CharacterId>;
export const SeatIndex = z.number().int().min(0).max(3);
const TileIdSchema = z.number().int().min(0).max(143);
const KindSchema = z.number().int().min(0).max(33);
export const DisplayName = z
  .string()
  .trim()
  .min(1)
  .max(20)
  .regex(/^[\p{L}\p{N} _.'-]+$/u, 'letters, numbers, spaces and _ . \' - only');

// ---------- room settings (product settings, docs/ruleset.md §13) ----------
export const RoomSettings = z.object({
  claimTimeoutMs: z.number().int().min(5000).max(60000).default(15000),
  turnTimeoutMs: z.number().int().min(10000).max(120000).default(30000),
  disconnectGraceMs: z.number().int().min(10000).max(600000).default(60000),
  nextHandDelayMs: z.number().int().min(2000).max(60000).default(10000),
  rounds: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]).default(4),
});
export type RoomSettings = z.infer<typeof RoomSettings>;

// ---------- room commands (client → server, with ack) ----------
export const RoomCreate = z.object({ settings: RoomSettings.partial().optional() });
export const RoomJoin = z.object({ code: RoomCode });
export const RoomTakeSeat = z.object({ seat: SeatIndex.nullable() });
export const RoomSetCharacter = z.object({ character: CharacterId });
export const RoomSetReady = z.object({ ready: z.boolean() });
export const RoomKick = z.object({ seat: SeatIndex });
export const RoomUpdateSettings = z.object({ settings: RoomSettings.partial() });
export const SetName = z.object({ name: DisplayName });

// ---------- gameplay commands ----------
export const PLAYER_ACTION_TYPES = ['DISCARD_TILE', 'CLAIM_CHOW', 'CLAIM_PONG', 'DECLARE_KONG', 'CLAIM_WIN', 'PASS'] as const;
export type PlayerActionType = (typeof PLAYER_ACTION_TYPES)[number];

export const ActionPayloads = {
  DISCARD_TILE: z.object({ tile: TileIdSchema }).strict(),
  CLAIM_CHOW: z.object({ tiles: z.tuple([TileIdSchema, TileIdSchema]) }).strict(),
  CLAIM_PONG: z.object({}).strict(),
  DECLARE_KONG: z.object({ mode: z.enum(['exposed', 'concealed', 'added']), kind: KindSchema.optional() }).strict(),
  CLAIM_WIN: z.object({}).strict(),
  PASS: z.object({}).strict(),
} as const;

/** Envelope for every gameplay command (spec §10). Player identity comes from the socket session. */
export const GameCommand = z
  .object({
    matchId: z.string().min(1).max(64),
    actionId: z.string().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/),
    expectedStateVersion: z.number().int().nonnegative(),
    actionType: z.string(),
    actionPayload: z.unknown(),
  })
  .strict();
export type GameCommand = z.infer<typeof GameCommand>;

export type ParsedAction =
  | { type: 'DISCARD_TILE'; tile: number }
  | { type: 'CLAIM_CHOW'; tiles: [number, number] }
  | { type: 'CLAIM_PONG' }
  | { type: 'DECLARE_KONG'; mode: 'exposed' | 'concealed' | 'added'; kind?: number }
  | { type: 'CLAIM_WIN' }
  | { type: 'PASS' };

/** Validates actionType/actionPayload. Returns null for unknown or system-only action types. */
export function parseAction(cmd: GameCommand): { ok: true; action: ParsedAction } | { ok: false; message: string } {
  if (!(PLAYER_ACTION_TYPES as readonly string[]).includes(cmd.actionType)) return { ok: false, message: `action ${cmd.actionType} is not a player action` };
  const type = cmd.actionType as PlayerActionType;
  const r = ActionPayloads[type].safeParse(cmd.actionPayload ?? {});
  if (!r.success) return { ok: false, message: r.error.issues.map((i) => i.message).join('; ') };
  return { ok: true, action: { type, ...(r.data as object) } as ParsedAction };
}

// ---------- errors ----------
export const ERROR_CODES = [
  'BAD_REQUEST',
  'UNAUTHORIZED',
  'RATE_LIMITED',
  'ROOM_NOT_FOUND',
  'ROOM_FULL',
  'NOT_IN_ROOM',
  'SEAT_TAKEN',
  'CHARACTER_TAKEN',
  'NOT_HOST',
  'MATCH_IN_PROGRESS',
  'NO_MATCH',
  'WRONG_MATCH',
  'STALE_VERSION',
  'NOT_SEATED',
  // engine codes
  'WRONG_PHASE',
  'NOT_YOUR_TURN',
  'ILLEGAL_TILE',
  'NOT_ELIGIBLE',
  'ALREADY_RESPONDED',
  'INVALID_PAYLOAD',
  'MATCH_OVER',
  'INTERNAL',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];
export interface ProtocolError {
  readonly code: ErrorCode;
  readonly message: string;
}
export type Ack<T = undefined> = { ok: true; data: T } | { ok: false; error: ProtocolError };

// ---------- server → client ----------
export interface SessionInfo {
  readonly playerId: string;
  readonly name: string;
  /** Secret reconnect token; store locally, never share. */
  readonly token: string;
}

export interface SeatInfo {
  readonly seat: number;
  readonly playerId: string | null;
  readonly name: string | null;
  readonly character: CharacterId | null;
  readonly ready: boolean;
  readonly connected: boolean;
  /** Disconnected longer than the grace period: timeouts are shortened (§13). */
  readonly away: boolean;
}

export interface RoomView {
  readonly code: string;
  readonly hostPlayerId: string;
  readonly status: 'lobby' | 'playing' | 'finished';
  readonly settings: RoomSettings;
  readonly seats: readonly SeatInfo[];
  /** Players in the room without a seat. */
  readonly unseated: readonly { playerId: string; name: string; connected: boolean }[];
  readonly matchId: string | null;
  readonly you: { playerId: string; seat: number | null };
}

export interface Deadline {
  readonly kind: 'turn' | 'claim' | 'nextHand';
  /** Epoch ms (server clock). */
  readonly at: number;
  readonly seat: number | null;
}

export interface GameUpdate {
  readonly matchId: string;
  readonly version: number;
  readonly events: readonly EventView[];
  readonly view: PlayerView;
  readonly deadline: Deadline | null;
  readonly serverTime: number;
}

export interface ServerToClient {
  'session:info': (s: SessionInfo) => void;
  'room:state': (room: RoomView) => void;
  'game:update': (u: GameUpdate) => void;
  'game:snapshot': (u: GameUpdate) => void;
  'session:replaced': () => void;
  'room:kicked': () => void;
}

export interface ClientToServer {
  'session:name': (p: unknown, ack: (a: Ack<SessionInfo>) => void) => void;
  'room:create': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'room:join': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'room:leave': (p: unknown, ack: (a: Ack) => void) => void;
  'room:seat': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'room:character': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'room:ready': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'room:kick': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'room:settings': (p: unknown, ack: (a: Ack<RoomView>) => void) => void;
  'game:action': (p: unknown, ack: (a: Ack<{ version: number }>) => void) => void;
  'game:sync': (p: unknown, ack: (a: Ack<GameUpdate>) => void) => void;
  'game:continue': (p: unknown, ack: (a: Ack) => void) => void;
}

export type { PlayerView, EventView };
