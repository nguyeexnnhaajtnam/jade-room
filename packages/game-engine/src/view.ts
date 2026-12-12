/**
 * Player-specific projection (hidden information, spec §11). Clients only ever
 * receive PlayerView / projected events — never MatchState.
 */
import { kindOf, legalWin, type Kind, type ScoreResult, type TileId } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';
import { kongOptions, liveWallCount, seatWindOf } from './engine';
import type { ClaimOption, GameEvent, HandOutcome, MatchState, MeldRecord, Settlement } from './types';

export interface MeldView {
  readonly type: MeldRecord['type'];
  /** null for another player's concealed kong. */
  readonly kind: Kind | null;
  readonly tiles: readonly TileId[] | null;
  readonly concealed: boolean;
  readonly claimedFrom: Seat | null;
}

export interface SeatView {
  readonly seat: Seat;
  readonly seatWind: number;
  readonly concealedCount: number;
  /** Own concealed tiles; also the winner's hand once a hand is won. */
  readonly hand: readonly TileId[] | null;
  readonly melds: readonly MeldView[];
  readonly bonus: readonly TileId[];
  readonly discards: readonly TileId[];
}

export type LegalAction =
  | { readonly type: 'DISCARD_TILE'; readonly tiles: readonly TileId[] }
  | { readonly type: 'CLAIM_WIN'; readonly faan: number; readonly selfDraw: boolean }
  | { readonly type: 'DECLARE_KONG'; readonly mode: 'exposed' | 'concealed' | 'added'; readonly kind: Kind }
  | { readonly type: 'CLAIM_PONG'; readonly kind: Kind }
  | { readonly type: 'CLAIM_CHOW'; readonly tiles: readonly [TileId, TileId] }
  | { readonly type: 'PASS' };

export type PhaseView =
  | { readonly type: 'awaitingHandStart' | 'handSettled' | 'matchOver' }
  | { readonly type: 'awaitingDraw'; readonly seat: Seat }
  | { readonly type: 'selfAction'; readonly seat: Seat; readonly drawn: TileId | null; readonly source: string }
  | { readonly type: 'claimWindow'; readonly reason: 'discard' | 'robKong'; readonly from: Seat; readonly tile: TileId; readonly youMayClaim: boolean; readonly youResponded: boolean }
  | { readonly type: 'handEnded'; readonly outcome: HandOutcomeView };

export type HandOutcomeView =
  | { readonly type: 'exhaustive' }
  | { readonly type: 'win'; readonly winner: Seat; readonly method: string; readonly payer: Seat | null; readonly winningTile: TileId; readonly score: ScoreResult };

export interface PlayerView {
  readonly matchId: string;
  readonly version: number;
  readonly viewer: Seat | null;
  readonly rulesetId: string;
  readonly dealer: Seat;
  readonly initialDealer: Seat;
  readonly prevailingWind: number;
  readonly handNumber: number;
  readonly scores: readonly number[];
  readonly liveWall: number;
  readonly wallTotal: number;
  readonly seats: readonly SeatView[];
  readonly phase: PhaseView;
  readonly legal: readonly LegalAction[];
  readonly lastSettlement: Settlement | null;
}

const revealAll = (s: MatchState) => s.phase.type === 'handEnded' || s.phase.type === 'handSettled' || s.phase.type === 'matchOver';

function meldView(m: MeldRecord, visible: boolean): MeldView {
  if (m.concealed && !visible) return { type: m.type, kind: null, tiles: null, concealed: true, claimedFrom: null };
  return { type: m.type, kind: m.kind, tiles: m.tiles, concealed: m.concealed, claimedFrom: m.claimedFrom };
}

/** Legal actions for one seat; only that seat's own options. */
export function legalActionsFor(state: MatchState, seat: Seat): LegalAction[] {
  const p = state.phase;
  const out: LegalAction[] = [];
  if (p.type === 'selfAction' && p.seat === seat) {
    const s = state.seats[seat]!;
    if (p.source !== 'claim') {
      const winning = p.drawn ?? s.hand[s.hand.length - 1];
      if (winning !== undefined) {
        const score = legalWin(
          {
            concealed: s.hand.map(kindOf),
            melds: s.melds.map((m) => ({ type: m.type, kind: m.kind, concealed: m.concealed })),
            winningKind: kindOf(winning),
            method: 'selfDraw',
            seatWind: seatWindOf(state, seat),
            prevailingWind: state.prevailingWind,
            bonus: s.bonus.map(kindOf),
            lastTile: p.lastTile,
            kongChain: p.source === 'replacement' ? p.kongChain : 0,
            heavenly: p.source === 'deal' && seat === state.dealer,
          },
          state.config,
        );
        if (score) out.push({ type: 'CLAIM_WIN', faan: score.totalFaan, selfDraw: true });
      }
      for (const k of kongOptions(state, seat)) out.push({ type: 'DECLARE_KONG', mode: k.mode, kind: k.kind });
    }
    out.push({ type: 'DISCARD_TILE', tiles: s.hand.slice() });
  }
  if (p.type === 'claimWindow' && p.options[seat] && !p.responses[seat]) {
    const kind = kindOf(p.tile);
    for (const o of p.options[seat] as readonly ClaimOption[]) {
      if (o.type === 'win') out.push({ type: 'CLAIM_WIN', faan: o.faan, selfDraw: false });
      if (o.type === 'kong') out.push({ type: 'DECLARE_KONG', mode: 'exposed', kind });
      if (o.type === 'pong') out.push({ type: 'CLAIM_PONG', kind });
      if (o.type === 'chow') out.push({ type: 'CLAIM_CHOW', tiles: o.tiles });
    }
    out.push({ type: 'PASS' });
  }
  return out;
}

function outcomeView(o: HandOutcome): HandOutcomeView {
  return o.type === 'exhaustive' ? o : { type: 'win', winner: o.winner, method: o.method, payer: o.payer, winningTile: o.winningTile, score: o.score };
}

export function projectState(state: MatchState, viewer: Seat | null): PlayerView {
  const reveal = revealAll(state);
  const lastWin = state.phase.type === 'handEnded' ? state.phase.outcome : state.lastSettlement?.outcome;
  const winner = reveal && lastWin?.type === 'win' ? lastWin.winner : null;
  const p = state.phase;
  let phase: PhaseView;
  switch (p.type) {
    case 'awaitingDraw':
      phase = { type: 'awaitingDraw', seat: p.seat };
      break;
    case 'selfAction':
      phase = { type: 'selfAction', seat: p.seat, drawn: viewer === p.seat ? p.drawn : null, source: p.source };
      break;
    case 'claimWindow':
      phase = {
        type: 'claimWindow',
        reason: p.reason,
        from: p.from,
        tile: p.tile,
        youMayClaim: viewer !== null && !!p.options[viewer],
        youResponded: viewer !== null && !!p.responses[viewer],
      };
      break;
    case 'handEnded':
      phase = { type: 'handEnded', outcome: outcomeView(p.outcome) };
      break;
    default:
      phase = { type: p.type };
  }
  return {
    matchId: state.matchId,
    version: state.version,
    viewer,
    rulesetId: `${state.config.id}@${state.config.version}`,
    dealer: state.dealer,
    initialDealer: state.initialDealer,
    prevailingWind: state.prevailingWind,
    handNumber: state.handNumber,
    scores: state.scores.slice(),
    liveWall: liveWallCount(state),
    wallTotal: state.wall.length,
    seats: state.seats.map((s, i) => {
      const seat = i as Seat;
      const own = viewer === seat;
      return {
        seat,
        seatWind: seatWindOf(state, seat),
        concealedCount: s.hand.length,
        hand: own || seat === winner ? s.hand.slice() : null,
        melds: s.melds.map((m) => meldView(m, own || reveal)),
        bonus: s.bonus.slice(),
        discards: s.discards.slice(),
      };
    }),
    phase,
    legal: viewer === null ? [] : legalActionsFor(state, viewer),
    lastSettlement: state.lastSettlement,
  };
}

/** Event as seen by `viewer`. Private tiles and other players' claim eligibility are removed. */
export type EventView =
  | Exclude<GameEvent, { type: 'tileDrawn' } | { type: 'claimWindowOpened' } | { type: 'kongDeclared' }>
  | { readonly type: 'tileDrawn'; readonly seat: Seat; readonly tile: TileId | null; readonly replacement: boolean }
  | { readonly type: 'claimWindowOpened'; readonly reason: 'discard' | 'robKong'; readonly from: Seat; readonly tile: TileId; readonly youMayClaim: boolean }
  | { readonly type: 'kongDeclared'; readonly seat: Seat; readonly mode: 'exposed' | 'concealed' | 'added'; readonly meld: MeldView };

export function projectEvent(e: GameEvent, viewer: Seat | null): EventView {
  switch (e.type) {
    case 'tileDrawn':
      return { type: 'tileDrawn', seat: e.seat, tile: e.privateTo === viewer ? e.tile : null, replacement: e.replacement };
    case 'claimWindowOpened':
      return { type: 'claimWindowOpened', reason: e.reason, from: e.from, tile: e.tile, youMayClaim: viewer !== null && e.eligible.includes(viewer) };
    case 'kongDeclared':
      return { type: 'kongDeclared', seat: e.seat, mode: e.mode, meld: meldView(e.meld, viewer === e.seat) };
    default:
      return e;
  }
}
