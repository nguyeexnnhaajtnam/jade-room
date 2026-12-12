export const ANIMATION_NAMES = [
  'idle',
  'breathing',
  'lookAtTiles',
  'thinking',
  'draw',
  'discard',
  'pong',
  'kong',
  'win',
  'lose',
] as const;

export type AnimationName = (typeof ANIMATION_NAMES)[number];
