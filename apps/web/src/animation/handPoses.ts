/**
 * Explicit hand poses: every finger joint of every digit is authored, including the ring and
 * little fingers (optional bones, characters/rigMapping.ts) and the thumb's opposition.
 *
 * Before this module a hand was a single curl angle applied to every joint of the index and
 * middle fingers (the ring and little fingers copied the middle finger, the thumb curled in the
 * same plane as the fingers). That reads as a claw: all fingertips hook equally, the fingers
 * stay parallel and the thumb never comes round to meet them.
 *
 * Joint conventions (rest rotations are identity, so local axes equal the character's axes in
 * the bind pose: arms hanging, palm toward the thigh, fingers pointing down):
 *   flex   rotation about local Z; positive curls the finger toward the palm
 *   spread rotation about local X; positive fans the finger toward the thumb side (forward)
 *   twist  rotation about local Y (along the bone)
 * Signs are mirrored per side in handRotations(); values here are written for either hand.
 *
 * Natural hands curl progressively from index to little finger and bend the middle joint most;
 * the fingertip joint follows at about two thirds of it. Values are degrees.
 */
import type { V3 } from '../characters/skeleton';

export interface DigitPose {
  /** Flexion of joints 1..3 (base, middle, tip). */
  readonly flex: readonly [number, number, number];
  readonly spread?: number;
  readonly twist?: number;
}

export interface HandPose {
  readonly thumb: DigitPose;
  readonly index: DigitPose;
  readonly middle: DigitPose;
  readonly ring: DigitPose;
  readonly pinky: DigitPose;
}

export type HandPoseName = 'relaxed' | 'restTable' | 'reach' | 'pinch' | 'hold' | 'place' | 'release' | 'fist' | 'chin' | 'present';

const d = (flex: [number, number, number], spread = 0, twist = 0): DigitPose => ({ flex, spread, twist });

export const HAND_POSES: Readonly<Record<HandPoseName, HandPose>> = {
  /** Hanging or resting in the lap: soft cascade, thumb resting alongside the index. */
  relaxed: {
    thumb: d([8, 10, 10], -4, 20),
    index: d([10, 16, 10], 2),
    middle: d([14, 20, 12], 0),
    ring: d([18, 24, 14], -2),
    pinky: d([22, 26, 16], -5),
  },
  /** Resting near the rail: soft finger cascade with the thumb tucked in. */
  restTable: {
    thumb: d([10, 12, 10], -5, 25),
    index: d([12, 16, 8], 1),
    middle: d([15, 19, 10], 0),
    ring: d([19, 23, 12], -1),
    pinky: d([23, 27, 14], -2),
  },
  /** Approaching a tile: hand open, thumb drawn away from the fingers to make room. */
  reach: {
    thumb: d([25, 5, 5], 4, 30),
    index: d([6, 8, 4], 6),
    middle: d([8, 10, 6], 1),
    ring: d([12, 14, 8], -4),
    pinky: d([16, 18, 10], -9),
  },
  /** Tile held between the thumb pad and the index and middle fingertips; ring and little tucked. */
  pinch: {
    thumb: d([15, 20, 20], -10, 60),
    index: d([30, 34, 18], 3),
    middle: d([28, 34, 20], 0),
    ring: d([40, 46, 28], -2),
    pinky: d([46, 50, 30], -5),
  },
  /** Carrying a tile: the pinch, a little firmer, with the outer fingers curled under it. */
  hold: {
    thumb: d([16, 24, 22], -12, 62),
    index: d([34, 38, 20], 2),
    middle: d([32, 38, 22], 0),
    ring: d([48, 54, 32], -2),
    pinky: d([54, 58, 34], -4),
  },
  /** Setting a tile down: fingertips pointing down onto the tile, thumb steadying it. */
  place: {
    thumb: d([14, 16, 14], -8, 55),
    index: d([24, 28, 14], 4),
    middle: d([22, 28, 16], 0),
    ring: d([34, 40, 24], -3),
    pinky: d([40, 44, 26], -6),
  },
  /** Letting go: fingers open and lift off, thumb opens. */
  release: {
    // Thumb opens sideways (in the palm plane), not down under the palm: it must clear the wall.
    thumb: d([8, 6, 6], 10, 20),
    index: d([8, 10, 6], 6),
    middle: d([10, 12, 8], 1),
    ring: d([14, 16, 10], -4),
    pinky: d([18, 20, 12], -8),
  },
  /** Celebration / kong slam: closed hand, thumb wrapped over the middle phalanges. */
  fist: {
    thumb: d([10, 40, 30], -25, 60),
    index: d([70, 85, 50], 0),
    middle: d([72, 88, 52], 0),
    ring: d([74, 88, 52], 0),
    pinky: d([76, 86, 50], 0),
  },
  /** Chin rest: loosely closed, index along the jaw. */
  chin: {
    thumb: d([15, 20, 15], -8, 45),
    index: d([30, 40, 24], 2),
    middle: d([48, 60, 36], 0),
    ring: d([54, 64, 38], -2),
    pinky: d([58, 64, 38], -4),
  },
  /** Presenting a meld: flat hand pushing tiles forward. */
  present: {
    thumb: d([12, 8, 8], 4, 15),
    index: d([4, 6, 4], 3),
    middle: d([4, 6, 4], 0),
    ring: d([6, 8, 6], -3),
    pinky: d([8, 10, 6], -6),
  },
};

const DIGITS = [
  ['thumb', 'Thumb'],
  ['index', 'Index'],
  ['middle', 'Middle'],
  ['ring', 'Ring'],
  ['pinky', 'Pinky'],
] as const;

/** Scales the flexion of every finger (not the thumb): character variation for idle hands. */
export function scaleHand(p: HandPose, flexScale: number): HandPose {
  const s = (g: DigitPose): DigitPose => ({ ...g, flex: [g.flex[0] * flexScale, g.flex[1] * flexScale, g.flex[2] * flexScale] });
  return { thumb: p.thumb, index: s(p.index), middle: s(p.middle), ring: s(p.ring), pinky: s(p.pinky) };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function blendDigit(a: DigitPose, b: DigitPose, t: number): DigitPose {
  return {
    flex: [lerp(a.flex[0], b.flex[0], t), lerp(a.flex[1], b.flex[1], t), lerp(a.flex[2], b.flex[2], t)],
    spread: lerp(a.spread ?? 0, b.spread ?? 0, t),
    twist: lerp(a.twist ?? 0, b.twist ?? 0, t),
  };
}
export function blendHand(a: HandPose, b: HandPose, t: number): HandPose {
  return {
    thumb: blendDigit(a.thumb, b.thumb, t),
    index: blendDigit(a.index, b.index, t),
    middle: blendDigit(a.middle, b.middle, t),
    ring: blendDigit(a.ring, b.ring, t),
    pinky: blendDigit(a.pinky, b.pinky, t),
  };
}

export function resolveHand(p: HandPose | HandPoseName): HandPose {
  return typeof p === 'string' ? HAND_POSES[p] : p;
}

/**
 * Per-bone Euler offsets (degrees, XYZ order: spread, twist, flex) for one hand, keyed by bone
 * name, covering the contract joints (…1, …2 of thumb/index/middle) and the optional ones.
 *
 * The thumb's base joint (Thumb1, the carpometacarpal joint) sits at the front edge of the palm
 * and its axes were measured on the production rig (?inspect=standing&shot=handpalm&hand={json}):
 *   flex[0]  palmar abduction: lifts the thumb away from the palm plane, toward the palm side
 *   spread   positive: radial abduction (forward, in the palm plane); negative: toward the index
 *   twist    positive: rolls the pad round toward the fingertips (opposition)
 * flex[1], flex[2] bend the thumb's distal joints (about local X: the thumb's nail faces sideways
 * at rest, so they hinge in the palm plane and follow the base joint's roll).
 */
export function handRotations(side: 'L' | 'R', pose: HandPose): Record<string, V3> {
  // Curling toward the palm is -Z on the left hand (palm faces -X) and +Z on the right.
  const s = side === 'L' ? -1 : 1;
  const out: Record<string, V3> = {};
  for (const [key, bone] of DIGITS) {
    const g = pose[key];
    for (let j = 0; j < 3; j++) {
      const name = `${bone}${j + 1}_${side}`;
      const flex = g.flex[j]! * s;
      if (j === 0) out[name] = [-(g.spread ?? 0), (g.twist ?? 0) * s, flex];
      // The thumb's distal joints hinge in the palm plane (nail faces sideways at rest).
      else if (key === 'thumb') out[name] = [g.flex[j]!, 0, 0];
      else out[name] = [0, 0, flex];
    }
  }
  return out;
}
