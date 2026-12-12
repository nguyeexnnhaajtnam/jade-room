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
  /**
   * Resting finger curl (degrees per joint, default 12). Long, fully jointed fingers
   * (production meshes) need less than the placeholder's short ones to read as relaxed.
   */
  readonly fingerCurl?: number;
}

const FINGERS_RELAXED = (side: 'L' | 'R', curl: number): PoseSpec['rot'] => {
  const s = side === 'L' ? -1 : 1;
  return {
    [`Index1_${side}`]: [0, 0, s * curl],
    [`Index2_${side}`]: [0, 0, s * curl * 1.2],
    [`Middle1_${side}`]: [0, 0, s * curl * 1.15],
    [`Middle2_${side}`]: [0, 0, s * curl * 1.3],
    [`Thumb1_${side}`]: [0, 0, s * curl * 0.4],
    [`Thumb2_${side}`]: [0, 0, s * curl * 0.5],
  };
};

export function basePose(p: Posture): PoseSpec {
  const lean = p.spineLean;
  const footY = 0.085 * p.height;
  return {
    hips: [0, p.hipsY, p.hipsZ ?? 0],
    rot: {
      Spine: [lean * 0.35, 0, 0],
      Spine1: [lean * 0.35, 0, 0],
      Spine2: [lean * 0.3, 0, 0],
      Neck: [p.headPitch * 0.4 - lean * 0.3, p.headYaw * 0.4, 0],
      Head: [p.headPitch * 0.6 - lean * 0.4, p.headYaw * 0.6, 0],
      ...FINGERS_RELAXED('L', p.fingerCurl ?? 12),
      ...FINGERS_RELAXED('R', p.fingerCurl ?? 12),
    },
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

function grip(side: 'L' | 'R', curl: number): PoseSpec {
  return { rot: FINGERS_RELAXED(side, curl) };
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
      { t: 2.6, pose: P(look(2, 7)) },
      { t: 4.4, pose: P(look(-1, -5)) },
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
      { t: 0, pose: P(lean(5), look(8, -4), armR(chin, 'up', 15, 0, [-0.3, 0.2, 0.3]), grip('R', 55)) },
      { t: 2.5, pose: P(lean(6), look(11, 3), armR([chin[0], chin[1] + 0.01, chin[2]], 'up', 15, 0, [-0.3, 0.2, 0.3]), grip('R', 55)) },
      { t: 5, pose: P(lean(5), look(8, -4), armR(chin, 'up', 15, 0, [-0.3, 0.2, 0.3]), grip('R', 55)) },
    ]),
  );

  const reachWall = P(lean(12), look(14, -6), armR([-0.1, 0.83, 0.4], 'down', 5, 20), grip('R', 8));
  const grabWall = P(lean(12), look(14, -6), armR([-0.1, 0.81, 0.41], 'down', 5, 30), grip('R', 45));
  const placeHand = P(lean(6), look(18, -10), armR([-0.24, 0.82, 0.27], 'down', 0, 25), grip('R', 40));
  clips.set(
    'draw',
    buildClip(rig, 'draw', [
      { t: 0, pose: P() },
      { t: 0.45, pose: reachWall },
      { t: 0.65, pose: grabWall },
      { t: 1.0, pose: placeHand },
      { t: 1.45, pose: P() },
    ]),
  );

  const pick = P(lean(6), look(18, 0), armR([-0.05, 0.85, 0.26], 'down', 5, 30), grip('R', 45));
  const toss = P(lean(16), look(16, 0), armR([0.0, 0.82, 0.5], 'down', 0, 10), grip('R', 10));
  const overWall = P(lean(12), look(17, 0), armR([-0.025, 0.9, 0.41], 'down', 0, 18), grip('R', 25));
  clips.set(
    'discard',
    buildClip(rig, 'discard', [
      { t: 0, pose: P() },
      { t: 0.3, pose: pick },
      // Arc over the own hand and wall rather than dragging through them.
      { t: 0.5, pose: overWall },
      { t: 0.7, pose: toss },
      { t: 0.85, pose: toss },
      { t: 1.3, pose: P() },
    ]),
  );

  // Presents the meld on the meld row, just beyond the own hand and short of the wall;
  // elbows held high so the forearms clear the table rim.
  const reveal = P(lean(10), look(14, 0), armR([-0.09, 0.845, 0.33], 'inward', 0, 10, REVEAL_POLE_R), armL([0.09, 0.845, 0.33], 'inward', 0, 10, REVEAL_POLE_L));
  clips.set(
    'pong',
    buildClip(rig, 'pong', [
      { t: 0, pose: P() },
      { t: 0.35, pose: reveal },
      { t: 1.1, pose: reveal },
      { t: 1.6, pose: P() },
    ]),
  );

  const raise = P(lean(-2), look(-4, 0), armR([-0.14, 1.08, 0.24], 'down', 0, -10), grip('R', 85));
  const slam = P(lean(12), look(16, 0), armR([-0.08, 0.8, 0.38], 'down', 0, 0), grip('R', 85));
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

  const armsUp = P(lean(-6), look(-12, 0), armR([-0.3, headY + 0.25, 0.12], 'up', 0), armL([0.3, headY + 0.25, 0.12], 'up', 0), grip('L', 70), grip('R', 70));
  const armsUpHigh = P(lean(-8), look(-14, 0), armR([-0.32, headY + 0.3, 0.1], 'up', 0), armL([0.32, headY + 0.3, 0.1], 'up', 0), grip('L', 75), grip('R', 75));
  clips.set(
    'win',
    buildClip(rig, 'win', [
      { t: 0, pose: P() },
      { t: 0.6, pose: armsUp },
      { t: 1.0, pose: armsUpHigh },
      { t: 2.0, pose: armsUpHigh },
    ]),
  );

  const slump = P(lean(-4), look(30, 0, 6), armR([-0.13, 0.64, 0.24], 'down', 15, 20), armL([0.13, 0.64, 0.24], 'down', -15, 20));
  clips.set(
    'lose',
    buildClip(rig, 'lose', [
      { t: 0, pose: slump },
      { t: 2.5, pose: P(lean(-4), look(32, -4, 6), armR([-0.13, 0.64, 0.24], 'down', 15, 20), armL([0.13, 0.64, 0.24], 'down', -15, 20)) },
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
