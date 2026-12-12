/**
 * Tiny typed event bus decoupling game flow from presentation
 * (character animation, audio). No React or Three.js dependency.
 */
import type { Seat } from '@jade/shared';
import type { AnimationName } from '../animation/clipNames';

export type GameEvent =
  | { type: 'animate'; seat: Seat; clip: AnimationName }
  | { type: 'tileDrawn'; seat: Seat }
  | { type: 'tileDiscarded'; seat: Seat }
  | { type: 'meld'; seat: Seat }
  | { type: 'handResult'; won: boolean }
  | { type: 'tileSelected' }
  | { type: 'uiClick' };

type Listener = (e: GameEvent) => void;

const listeners = new Set<Listener>();

export const gameEvents = {
  emit(e: GameEvent): void {
    for (const l of [...listeners]) l(e);
  },
  on(l: Listener): () => void {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  listenerCount(): number {
    return listeners.size;
  },
};
