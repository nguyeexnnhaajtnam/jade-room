/**
 * System actions the server issues on its own (docs/ruleset.md §13). These are a
 * fixed timeout policy, not a playing strategy: never claims, wins or kongs.
 */
import { kindOf } from '@jade/rules-hkos';
import type { GameAction, MatchState } from './types';

/** Action the server must apply immediately (no player decision involved), or null. */
export function automaticAction(state: MatchState): GameAction | null {
  const p = state.phase;
  if (p.type === 'awaitingDraw') return { type: 'DRAW_TILE', seat: p.seat };
  if (p.type === 'handEnded') return { type: 'SETTLE_HAND' };
  return null;
}

/** Action applied when the current decision deadline expires. */
export function timeoutAction(state: MatchState): GameAction | null {
  const p = state.phase;
  if (p.type === 'claimWindow') return { type: 'RESOLVE_CLAIMS' };
  if (p.type === 'selfAction') {
    const hand = state.seats[p.seat]!.hand;
    const tile = p.drawn !== null && hand.includes(p.drawn) ? p.drawn : hand.slice().sort((a, b) => kindOf(a) - kindOf(b) || a - b).at(-1)!;
    return { type: 'DISCARD_TILE', seat: p.seat, tile };
  }
  return null;
}
