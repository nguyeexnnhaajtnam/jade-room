/**
 * Authoritative match state for HKOS_V1 (docs/ruleset.md, docs/architecture.md).
 * Plain JSON-serialisable data: the server persists it as-is.
 */
import type { RulesetConfig, ScoreResult, TileId, Kind, WinMethod, PointTransfer } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';

export type { Seat };

export interface MeldRecord {
  readonly type: 'chow' | 'pong' | 'kong';
  /** Lowest kind (chow) or repeated kind. */
  readonly kind: Kind;
  readonly tiles: readonly TileId[];
  /** Concealed kong (R-MELD-KONG-CONCEALED). */
  readonly concealed: boolean;
  /** Seat whose discard completed this meld (exposed melds claimed from a discard). */
  readonly claimedFrom: Seat | null;
  readonly claimedTile: TileId | null;
}

export interface SeatState {
  /** Concealed tiles (unordered). */
  readonly hand: readonly TileId[];
  readonly melds: readonly MeldRecord[];
  readonly bonus: readonly TileId[];
  /** Discards still on the table (claimed tiles move to the claimer's meld). */
  readonly discards: readonly TileId[];
}

export type ClaimOption =
  | { readonly type: 'win'; readonly faan: number }
  | { readonly type: 'kong' }
  | { readonly type: 'pong' }
  | { readonly type: 'chow'; readonly tiles: readonly [TileId, TileId] };

export type ClaimResponse =
  | { readonly type: 'win' }
  | { readonly type: 'kong' }
  | { readonly type: 'pong' }
  | { readonly type: 'chow'; readonly tiles: readonly [TileId, TileId] }
  | { readonly type: 'pass' };

export type Phase =
  /** Match created, first hand not dealt yet. */
  | { readonly type: 'awaitingHandStart' }
  /** Turn start: the seat must draw (the server issues DRAW_TILE immediately). */
  | { readonly type: 'awaitingDraw'; readonly seat: Seat }
  /** Self-action after a deal, draw, replacement draw or claim. */
  | {
      readonly type: 'selfAction';
      readonly seat: Seat;
      readonly drawn: TileId | null;
      readonly source: 'deal' | 'draw' | 'replacement' | 'claim';
      /** Consecutive kongs this turn (for W-KONG-REPLACEMENT / W-DOUBLE-KONG). */
      readonly kongChain: number;
      /** The draw that started this turn was the last live tile (W-LAST-TILE). */
      readonly lastTile: boolean;
    }
  /** Claim window after a discard, or after an added kong (robbing). */
  | {
      readonly type: 'claimWindow';
      readonly reason: 'discard' | 'robKong';
      readonly from: Seat;
      readonly tile: TileId;
      /** Options per eligible seat (private to that seat). */
      readonly options: Readonly<Partial<Record<Seat, readonly ClaimOption[]>>>;
      readonly responses: Readonly<Partial<Record<Seat, ClaimResponse>>>;
      /** For robKong: index of the declarer's pong being upgraded. */
      readonly meldIndex: number | null;
      readonly kongChain: number;
    }
  /** Hand over (win or exhaustive draw); SETTLE_HAND applies payments. */
  | { readonly type: 'handEnded'; readonly outcome: HandOutcome }
  /** Settled; START_NEXT_HAND deals the next hand. */
  | { readonly type: 'handSettled' }
  | { readonly type: 'matchOver' };

export type HandOutcome =
  | {
      readonly type: 'win';
      readonly winner: Seat;
      readonly method: WinMethod;
      /** Discarder / robbed declarer; null for self-draw. */
      readonly payer: Seat | null;
      readonly winningTile: TileId;
      readonly score: ScoreResult;
    }
  | { readonly type: 'exhaustive' };

export interface Settlement {
  readonly handNumber: number;
  readonly outcome: HandOutcome;
  readonly deltas: readonly number[];
  readonly transfers: readonly PointTransfer[];
  readonly basePoints: number;
  readonly dealer: Seat;
  readonly prevailingWind: number;
  readonly dealerStays: boolean;
}

export interface MatchState {
  readonly matchId: string;
  readonly config: RulesetConfig;
  /** Monotonic; +1 per accepted action. */
  readonly version: number;
  readonly initialDealer: Seat;
  readonly dealer: Seat;
  /** 0–3 = E S W N (R-SEAT-4). */
  readonly prevailingWind: number;
  /** 1-based count of hands dealt in this match. */
  readonly handNumber: number;
  readonly scores: readonly number[];
  readonly wall: readonly TileId[];
  readonly seats: readonly SeatState[];
  readonly phase: Phase;
  /** Earthly-hand bookkeeping: dealer's first discard pending / any claim or kong so far. */
  readonly dealerFirstDiscard: boolean;
  readonly interrupted: boolean;
  readonly lastSettlement: Settlement | null;
  readonly history: readonly Settlement[];
}

export type GameAction =
  | { readonly type: 'CREATE_MATCH'; readonly matchId: string; readonly config: RulesetConfig; readonly initialDealer: Seat }
  | { readonly type: 'START_HAND'; readonly wallOrder: readonly TileId[] }
  | { readonly type: 'DRAW_TILE'; readonly seat: Seat }
  | { readonly type: 'DISCARD_TILE'; readonly seat: Seat; readonly tile: TileId }
  | { readonly type: 'CLAIM_CHOW'; readonly seat: Seat; readonly tiles: readonly [TileId, TileId] }
  | { readonly type: 'CLAIM_PONG'; readonly seat: Seat }
  | { readonly type: 'DECLARE_KONG'; readonly seat: Seat; readonly mode: 'exposed' | 'concealed' | 'added'; readonly kind?: Kind }
  | { readonly type: 'CLAIM_WIN'; readonly seat: Seat }
  | { readonly type: 'PASS'; readonly seat: Seat }
  | { readonly type: 'RESOLVE_CLAIMS' }
  | { readonly type: 'SETTLE_HAND' }
  | { readonly type: 'START_NEXT_HAND'; readonly wallOrder: readonly TileId[] };

export type ErrorCode =
  | 'WRONG_PHASE'
  | 'NOT_YOUR_TURN'
  | 'ILLEGAL_TILE'
  | 'NOT_ELIGIBLE'
  | 'ALREADY_RESPONDED'
  | 'INVALID_PAYLOAD'
  | 'MATCH_OVER';

export interface GameError {
  readonly code: ErrorCode;
  readonly message: string;
}

/**
 * Domain events, in order, for each accepted action. `privateTo` marks events whose
 * `tile` must only be shown to that seat (projection strips it for everyone else).
 */
export type GameEvent =
  | { readonly type: 'handStarted'; readonly handNumber: number; readonly dealer: Seat; readonly prevailingWind: number }
  | { readonly type: 'tileDrawn'; readonly seat: Seat; readonly tile: TileId | null; readonly replacement: boolean; readonly privateTo: Seat }
  | { readonly type: 'bonusExposed'; readonly seat: Seat; readonly tile: TileId }
  | { readonly type: 'tileDiscarded'; readonly seat: Seat; readonly tile: TileId }
  | { readonly type: 'claimWindowOpened'; readonly reason: 'discard' | 'robKong'; readonly from: Seat; readonly tile: TileId; readonly eligible: readonly Seat[] }
  | { readonly type: 'claimResolved'; readonly winner: Seat | null; readonly claim: ClaimResponse['type'] | 'none' }
  | { readonly type: 'meldMade'; readonly seat: Seat; readonly meld: MeldRecord; readonly from: Seat | null }
  | { readonly type: 'kongDeclared'; readonly seat: Seat; readonly mode: 'exposed' | 'concealed' | 'added'; readonly meld: MeldRecord }
  | { readonly type: 'handWon'; readonly outcome: HandOutcome & { type: 'win' } }
  | { readonly type: 'exhaustiveDraw' }
  | { readonly type: 'handSettled'; readonly settlement: Settlement }
  | { readonly type: 'matchEnded'; readonly scores: readonly number[] };

export type ReduceResult =
  | { readonly ok: true; readonly state: MatchState; readonly events: readonly GameEvent[] }
  | { readonly ok: false; readonly error: GameError };
