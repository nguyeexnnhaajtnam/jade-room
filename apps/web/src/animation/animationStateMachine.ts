/**
 * Pure character animation state machine (no Three.js).
 *
 * - "Rest" clips loop (idle, lookAtTiles, thinking, lose).
 * - "Action" clips play once (draw, discard, pong, kong, win) and then return to the rest clip.
 * - Requesting a rest clip while an action plays only changes where the action returns to.
 * - Actions are only interrupted by actions of equal or higher priority.
 * - `breathing` is an always-on additive layer and is never a state.
 */
import type { AnimationName } from './clipNames';

export type RestClip = 'idle' | 'lookAtTiles' | 'thinking' | 'lose';
export type ActionClip = 'draw' | 'discard' | 'pong' | 'kong' | 'win';

export interface ClipSpec {
  readonly kind: 'rest' | 'action' | 'layer';
  readonly priority: number;
  /** Cross-fade duration into this clip, seconds. */
  readonly fadeIn: number;
  /** Hold the final frame instead of returning to rest. */
  readonly holdAtEnd?: boolean;
}

export const CLIP_SPECS: Record<AnimationName, ClipSpec> = {
  idle: { kind: 'rest', priority: 0, fadeIn: 0.6 },
  lookAtTiles: { kind: 'rest', priority: 0, fadeIn: 0.5 },
  thinking: { kind: 'rest', priority: 0, fadeIn: 0.6 },
  lose: { kind: 'rest', priority: 0, fadeIn: 0.8 },
  breathing: { kind: 'layer', priority: 0, fadeIn: 0 },
  draw: { kind: 'action', priority: 1, fadeIn: 0.25 },
  discard: { kind: 'action', priority: 1, fadeIn: 0.25 },
  pong: { kind: 'action', priority: 2, fadeIn: 0.2 },
  kong: { kind: 'action', priority: 2, fadeIn: 0.2 },
  win: { kind: 'action', priority: 3, fadeIn: 0.3, holdAtEnd: true },
};

export interface AnimState {
  /** Clip currently driving the pose. */
  readonly current: AnimationName;
  /** Rest clip to return to once an action finishes. */
  readonly rest: RestClip;
}

export type Command =
  | { readonly type: 'play'; readonly clip: AnimationName; readonly fade: number }
  | { readonly type: 'none' };

export const INITIAL_ANIM_STATE: AnimState = { current: 'idle', rest: 'idle' };

export function request(state: AnimState, clip: AnimationName): { state: AnimState; command: Command } {
  const spec = CLIP_SPECS[clip];
  const currentSpec = CLIP_SPECS[state.current];
  if (spec.kind === 'layer') return { state, command: { type: 'none' } };

  if (spec.kind === 'rest') {
    const rest = clip as RestClip;
    if (currentSpec.kind === 'action') {
      // Defer: the action finishes first, then returns to the new rest clip.
      return { state: { ...state, rest }, command: { type: 'none' } };
    }
    if (state.current === clip) return { state: { ...state, rest }, command: { type: 'none' } };
    return { state: { current: clip, rest }, command: { type: 'play', clip, fade: spec.fadeIn } };
  }

  // Action clip.
  if (currentSpec.kind === 'action' && spec.priority < currentSpec.priority) {
    return { state, command: { type: 'none' } };
  }
  return { state: { ...state, current: clip }, command: { type: 'play', clip, fade: spec.fadeIn } };
}

/** Called when a one-shot action clip reaches its end. */
export function finished(state: AnimState, clip: AnimationName): { state: AnimState; command: Command } {
  if (clip !== state.current) return { state, command: { type: 'none' } };
  const spec = CLIP_SPECS[clip];
  if (spec.kind !== 'action' || spec.holdAtEnd) return { state, command: { type: 'none' } };
  const rest = state.rest;
  return { state: { ...state, current: rest }, command: { type: 'play', clip: rest, fade: 0.45 } };
}
