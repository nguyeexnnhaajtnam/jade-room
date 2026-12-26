/**
 * Accepted server events → presentation cues (character clips, sounds, tile flights).
 *
 * Presentation never gates state: the table model is replaced as soon as an update
 * arrives, and these cues only decorate the change. Every clip is interruptible
 * (the animation state machine cross-fades to whatever is requested next).
 * Snapshots (reconnect / resync) produce no cues, so nothing stale is replayed.
 */
import type { EventView } from '@jade/game-engine';
import type { Seat } from '@jade/shared';
import type { AnimationName } from '../animation/clipNames';
import { toVisual } from './tableModel';

export type Cue =
  | { readonly type: 'animate'; readonly seat: Seat; readonly clip: AnimationName }
  | { readonly type: 'drawn'; readonly seat: Seat; readonly replacement: boolean }
  | { readonly type: 'discarded'; readonly seat: Seat; readonly tileId: number }
  | { readonly type: 'meld'; readonly seat: Seat }
  | { readonly type: 'result'; readonly won: boolean };

export function cuesFor(events: readonly EventView[], viewer: Seat): Cue[] {
  const v = (s: number) => toVisual(s, viewer);
  const out: Cue[] = [];
  for (const e of events) {
    switch (e.type) {
      case 'handStarted':
        for (const s of [0, 1, 2, 3] as Seat[]) out.push({ type: 'animate', seat: s, clip: s === 0 ? 'lookAtTiles' : 'idle' });
        break;
      case 'tileDrawn':
        out.push({ type: 'animate', seat: v(e.seat), clip: 'draw' }, { type: 'drawn', seat: v(e.seat), replacement: e.replacement });
        break;
      case 'bonusExposed':
        out.push({ type: 'animate', seat: v(e.seat), clip: 'pong' }, { type: 'meld', seat: v(e.seat) });
        break;
      case 'tileDiscarded':
        out.push({ type: 'animate', seat: v(e.seat), clip: 'discard' }, { type: 'discarded', seat: v(e.seat), tileId: e.tile });
        break;
      case 'meldMade':
        out.push({ type: 'animate', seat: v(e.seat), clip: 'pong' }, { type: 'meld', seat: v(e.seat) });
        break;
      case 'kongDeclared':
        out.push({ type: 'animate', seat: v(e.seat), clip: 'kong' }, { type: 'meld', seat: v(e.seat) });
        break;
      case 'handWon': {
        const w = v(e.outcome.winner);
        for (const s of [0, 1, 2, 3] as Seat[]) out.push({ type: 'animate', seat: s, clip: s === w ? 'win' : 'lose' });
        out.push({ type: 'result', won: w === 0 });
        break;
      }
      case 'exhaustiveDraw':
        for (const s of [0, 1, 2, 3] as Seat[]) out.push({ type: 'animate', seat: s, clip: 'thinking' });
        out.push({ type: 'result', won: false });
        break;
      default:
        break;
    }
  }
  return out;
}
