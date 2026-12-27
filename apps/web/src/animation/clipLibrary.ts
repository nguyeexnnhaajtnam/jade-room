/**
 * PROCEDURAL PLACEHOLDER ANIMATION CLIPS.
 * Authored in code as IK-driven keyframe poses; intended to be replaced by
 * motion-captured / hand-keyed clips embedded in production GLB files.
 *
 * Character-local landmarks (character faces +Z, seat centre at origin):
 *   table top y = 0.76, table edge z ≈ 0.18, own hand tiles z ≈ 0.31,
 *   wall z ≈ 0.41, discard zone z ≈ 0.45–0.58, table centre z = 0.68.
 */
import * as THREE from 'three';
import type { V3 } from '../characters/skeleton';
import type { AnimationName } from './clipNames';
import { buildClip as bake, mergePose, type Keyframe, type LimbGoal, type PoseSpec, type RigBones } from './poseBaker';
import type { ContactEnv } from './contacts';
import { HAND_POSES, scaleHand, type HandPoseName } from './handPoses';

export interface Posture {
  /** Forward lean of the spine in degrees (negative leans back). */
  readonly spineLean: number;
  readonly headPitch: number;
  readonly headYaw: number;
  /** Hips local Y when seated. */
  readonly hipsY: number;
  /**
   * Hips forward offset when seated (default 0). Shorter legs sit further forward on the seat so
   * the thighs clear its front edge while the feet stay on the floor.
   */
  readonly hipsZ?: number;
  /** Lateral foot offset from hip joint. */
  readonly footSpread: number;
  /** Feet target Z (forward). */
  readonly footZ: number;
  readonly restL: LimbGoal;
  readonly restR: LimbGoal;
  /** Character height scale, used to place reach targets. */
  readonly height: number;
  readonly hipHalf: number;
  /** Hand pose of each resting hand (animation/handPoses.ts); default 'restTable'. */
  readonly restHandL?: HandPoseName;
  readonly restHandR?: HandPoseName;
  /** Scales the resting hands' finger flexion: a tense hand curls more, a loose one less. */
  readonly restHandFlex?: number;
  /**
   * Character idle (seated body language), degrees. Shoulders: positive drops them back and
   * down (upright, open chest), negative rounds them forward. Head roll tilts the head toward
   * the character's left. Torso yaw turns the chest toward the left.
   */
  readonly shoulders?: number;
  readonly headRoll?: number;
  readonly torsoYaw?: number;
  /** Idle look-around amplitude (1 = default glances); a restless character looks around more. */
  readonly idleLook?: number;
}

export function basePose(p: Posture): PoseSpec {
  const lean = p.spineLean;
  const footY = 0.085 * p.height;
  return {
    hips: [0, p.hipsY, p.hipsZ ?? 0],
    rot: {
      Spine: [lean * 0.35, (p.torsoYaw ?? 0) * 0.3, 0],
      Spine1: [lean * 0.35, (p.torsoYaw ?? 0) * 0.35, 0],
      Spine2: [lean * 0.3, (p.torsoYaw ?? 0) * 0.35, 0],
      Neck: [p.headPitch * 0.4 - lean * 0.3, p.headYaw * 0.4 - (p.torsoYaw ?? 0) * 0.4, (p.headRoll ?? 0) * 0.4],
      Head: [p.headPitch * 0.6 - lean * 0.4, p.headYaw * 0.6 - (p.torsoYaw ?? 0) * 0.6, (p.headRoll ?? 0) * 0.6],
      // Shoulder girdle: drawn back/down (positive) or rounded forward (negative).
      // (Clavicles point along ±X at rest: Y swings the shoulder back, Z drops it.)
      Shoulder_L: [0, (p.shoulders ?? 0) * 0.5, -(p.shoulders ?? 0) * 0.4],
      Shoulder_R: [0, -(p.shoulders ?? 0) * 0.5, (p.shoulders ?? 0) * 0.4],
    },
    handL: scaleHand(HAND_POSES[p.restHandL ?? 'restTable'], p.restHandFlex ?? 1),
    handR: scaleHand(HAND_POSES[p.restHandR ?? 'restTable'], p.restHandFlex ?? 1),
    legL: { target: [p.hipHalf + p.footSpread, footY, p.footZ], pole: [p.hipHalf + p.footSpread * 2, 1.2, 1.4], yaw: 6 },
    legR: { target: [-p.hipHalf - p.footSpread, footY, p.footZ], pole: [-p.hipHalf - p.footSpread * 2, 1.2, 1.4], yaw: -6 },
    armL: p.restL,
    armR: p.restR,
  };
}

function look(pitch: number, yaw: number, spine2 = 0): PoseSpec {
  return { rot: { Neck: [pitch * 0.4, yaw * 0.4, 0], Head: [pitch * 0.6, yaw * 0.6, 0], Spine2: [spine2, 0, 0] } };
}

function lean(deg: number): PoseSpec {
  return { rot: { Spine: [deg * 0.35, 0, 0], Spine1: [deg * 0.35, 0, 0], Spine2: [deg * 0.3, 0, 0], Neck: [-deg * 0.3, 0, 0], Head: [-deg * 0.3, 0, 0] } };
}

/** Explicit hand pose for one hand (replaces the resting hand). */
function hand(side: 'L' | 'R', name: HandPoseName): PoseSpec {
  return side === 'L' ? { handL: HAND_POSES[name] } : { handR: HAND_POSES[name] };
}

const POLE_R: V3 = [-0.55, 0.45, -0.35];
const POLE_L: V3 = [0.55, 0.45, -0.35];

function armR(target: V3, palm: LimbGoal['palm'] = 'down', yaw = 10, pitch = 0, pole: V3 = POLE_R): PoseSpec {
  return { armR: { target, pole, palm, yaw, pitch } };
}
function armL(target: V3, palm: LimbGoal['palm'] = 'down', yaw = -10, pitch = 0, pole: V3 = POLE_L): PoseSpec {
  return { armL: { target, pole, palm, yaw, pitch } };
}

const REVEAL_POLE_L: V3 = [0.35, 0.9, -0.3];
const REVEAL_POLE_R: V3 = [-0.35, 0.9, -0.3];

const compose = (...parts: PoseSpec[]): PoseSpec => parts.reduce((acc, p) => mergePose(acc, p), {} as PoseSpec);

/**
 * Builds every clip for one rig. With env, arm poses are lifted clear of the table,
 * tiles and rim (see contacts.ts); without it poses are baked exactly as authored.
 */
/**
 * Bakes every clip in character-local space. The baker reads world matrices, so the root is
 * temporarily detached (identity world transform) whatever the caller has attached it to:
 * results must not depend on which chair the character sits in.
 */
export function buildClipLibrary(rig: RigBones, p: Posture, env?: ContactEnv): Map<AnimationName, THREE.AnimationClip> {
  const parent = rig.root.parent;
  if (parent) parent.remove(rig.root);
  rig.root.updateMatrixWorld(true);
  try {
    return buildClipLibraryLocal(rig, p, env);
  } finally {
    if (parent) {
      parent.add(rig.root);
      parent.updateMatrixWorld(true);
    }
  }
}

function buildClipLibraryLocal(rig: RigBones, p: Posture, env?: ContactEnv): Map<AnimationName, THREE.AnimationClip> {
  const buildClip = (r: RigBones, name: string, keys: readonly Keyframe[], filter?: Parameters<typeof bake>[3]) => bake(r, name, keys, filter, filter ? undefined : env);
  const base = basePose(p);
  const P = (...over: PoseSpec[]) => compose(base, ...over);
  const headY = p.hipsY + 0.62 * p.height;
  const clips = new Map<AnimationName, THREE.AnimationClip>();

  clips.set(
    'idle',
    buildClip(rig, 'idle', [
      { t: 0, pose: P() },
      { t: 2.6, pose: P(look(2 * (p.idleLook ?? 1), 7 * (p.idleLook ?? 1))) },
      { t: 4.4, pose: P(look(-1 * (p.idleLook ?? 1), -5 * (p.idleLook ?? 1))) },
      { t: 6.5, pose: P() },
    ]),
  );

  clips.set(
    'lookAtTiles',
    buildClip(rig, 'lookAtTiles', [
      { t: 0, pose: P(look(18, 0, 4)) },
      { t: 2.2, pose: P(look(20, 5, 4)) },
      { t: 4.4, pose: P(look(18, 0, 4)) },
    ]),
  );

  const chin: V3 = [-0.06, headY - 0.2, 0.15];
  clips.set(
    'thinking',
    buildClip(rig, 'thinking', [
      { t: 0, pose: P(lean(5), look(8, -4), armR(chin, 'up', 15, 0, [-0.3, 0.2, 0.3]), hand('R', 'chin')) },
      { t: 2.5, pose: P(lean(6), look(11, 3), armR([chin[0], chin[1] + 0.01, chin[2]], 'up', 15, 0, [-0.3, 0.2, 0.3]), hand('R', 'chin')) },
      { t: 5, pose: P(lean(5), look(8, -4), armR(chin, 'up', 15, 0, [-0.3, 0.2, 0.3]), hand('R', 'chin')) },
    ]),
  );

  // Hand states through a tile action: reach (open, thumb drawn back) -> pinch (thumb pad meets
  // the index and middle fingertips on the tile) -> hold (carrying) -> place -> release -> rest.
  const reachWall = P(lean(12), look(14, -6), armR([-0.1, 0.83, 0.4], 'down', 5, 8), hand('R', 'reach'));
  // A right hand resting in the lap first rises clear of the table edge, and returns the same way.
  const viaEdge = (t: number): Keyframe[] => (p.restR.target[1] < 0.76 ? [{ t, pose: P(lean(5), armR([-0.24, 0.9, 0.17], 'down', 5, 8)) }] : []);
  const grabWall = P(lean(12), look(14, -6), armR([-0.1, 0.81, 0.41], 'down', 5, 16), hand('R', 'pinch'));
  const carry = P(lean(9), look(16, -8), armR([-0.17, 0.87, 0.33], 'down', 2, 20), hand('R', 'hold'));
  const placeHand = P(lean(6), look(18, -10), armR([-0.24, 0.82, 0.27], 'down', 0, 25), hand('R', 'place'));
  const letGo = P(lean(5), look(16, -8), armR([-0.24, 0.84, 0.25], 'down', 0, 12), hand('R', 'release'));
  clips.set(
    'draw',
    buildClip(rig, 'draw', [
      { t: 0, pose: P() },
      ...viaEdge(0.22),
      { t: 0.45, pose: reachWall },
      { t: 0.65, pose: grabWall },
      { t: 0.85, pose: carry },
      { t: 1.0, pose: placeHand },
      { t: 1.15, pose: letGo },
      ...viaEdge(1.3),
      { t: 1.5, pose: P() },
    ]),
  );

  const approach = P(lean(5), look(18, 0), armR([-0.1, 0.88, 0.26], 'down', 5, 8), hand('R', 'reach'));
  const pick = P(lean(6), look(18, 0), armR([-0.05, 0.85, 0.26], 'down', 5, 16), hand('R', 'pinch'));
  const overWall = P(lean(12), look(17, 0), armR([-0.025, 0.9, 0.41], 'down', 0, 18), hand('R', 'hold'));
  const toss = P(lean(16), look(16, 0), armR([0.0, 0.82, 0.5], 'down', 0, 10), hand('R', 'place'));
  const released = P(lean(15), look(16, 0), armR([0.0, 0.87, 0.48], 'down', 0, 0), hand('R', 'release'));
  clips.set(
    'discard',
    buildClip(rig, 'discard', [
      { t: 0, pose: P() },
      { t: 0.18, pose: approach },
      { t: 0.3, pose: pick },
      // Arc over the own hand and wall rather than dragging through them.
      { t: 0.5, pose: overWall },
      { t: 0.7, pose: toss },
      { t: 0.85, pose: released },
      ...viaEdge(1.08),
      { t: 1.3, pose: P() },
    ]),
  );

  // Presents the meld on the meld row, just beyond the own hand and short of the wall;
  // elbows held high so the forearms clear the table rim.
  const reveal = P(
    lean(10),
    look(14, 0),
    armR([-0.09, 0.845, 0.33], 'inward', 0, 10, REVEAL_POLE_R),
    armL([0.09, 0.845, 0.33], 'inward', 0, 10, REVEAL_POLE_L),
    hand('L', 'present'),
    hand('R', 'present'),
  );
  clips.set(
    'pong',
    buildClip(rig, 'pong', [
      { t: 0, pose: P() },
      { t: 0.35, pose: reveal },
      { t: 1.1, pose: reveal },
      { t: 1.6, pose: P() },
    ]),
  );

  const raise = P(lean(-2), look(-4, 0), armR([-0.14, 1.08, 0.24], 'down', 0, -10), hand('R', 'hold'));
  const slam = P(lean(12), look(16, 0), armR([-0.08, 0.8, 0.38], 'down', 0, 0), hand('R', 'place'));
  clips.set(
    'kong',
    buildClip(rig, 'kong', [
      { t: 0, pose: P() },
      { t: 0.4, pose: raise },
      { t: 0.62, pose: slam },
      { t: 1.2, pose: slam },
      { t: 1.8, pose: P() },
    ]),
  );

  const armsUp = P(lean(-6), look(-12, 0), armR([-0.3, headY + 0.25, 0.12], 'up', 0), armL([0.3, headY + 0.25, 0.12], 'up', 0), hand('L', 'fist'), hand('R', 'fist'));
  const armsUpHigh = P(lean(-8), look(-14, 0), armR([-0.32, headY + 0.3, 0.1], 'up', 0), armL([0.32, headY + 0.3, 0.1], 'up', 0), hand('L', 'fist'), hand('R', 'fist'));
  clips.set(
    'win',
    buildClip(rig, 'win', [
      { t: 0, pose: P() },
      { t: 0.6, pose: armsUp },
      { t: 1.0, pose: armsUpHigh },
      { t: 2.0, pose: armsUpHigh },
    ]),
  );

  // Hands drop to the lap: just above the thighs (which rise with the seat height) and behind
  // the table edge, whose underside is only a few centimetres above a tall sitter's lap.
  const lapY = Math.max(0.64, p.hipsY + 0.05);
  const lapZ = p.hipsY > 0.62 ? 0.16 : 0.24;
  const slump = P(lean(-4), look(30, 0, 6), armR([-0.13, lapY, lapZ], 'down', 15, 20), armL([0.13, lapY, lapZ], 'down', -15, 20), hand('L', 'relaxed'), hand('R', 'relaxed'));
  clips.set(
    'lose',
    buildClip(rig, 'lose', [
      { t: 0, pose: slump },
      { t: 2.5, pose: P(lean(-4), look(32, -4, 6), armR([-0.13, lapY, lapZ], 'down', 15, 20), armL([0.13, lapY, lapZ], 'down', -15, 20), hand('L', 'relaxed'), hand('R', 'relaxed')) },
      { t: 5, pose: slump },
    ]),
  );

  // Additive breathing layer: only torso bones, reference frame = base pose.
  const breathe = buildClip(
    rig,
    'breathing',
    [
      { t: 0, pose: base },
      { t: 1.9, pose: P({ rot: { Spine1: [-1.4, 0, 0], Spine2: [-1.0, 0, 0], Neck: [1.2, 0, 0], Shoulder_L: [0, 0, 1.2], Shoulder_R: [0, 0, -1.2] } }) },
      { t: 4.2, pose: base },
    ],
    ['Spine1', 'Spine2', 'Neck', 'Shoulder_L', 'Shoulder_R'],
  );
  clips.set('breathing', THREE.AnimationUtils.makeClipAdditive(breathe));

  return clips;
}
