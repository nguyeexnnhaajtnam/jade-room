/**
 * Bakes declarative poses (Euler offsets + IK hand/foot targets) into bone
 * quaternions, then into THREE.AnimationClips. Works on any rig that follows
 * the shared skeleton naming convention.
 */
import * as THREE from 'three';
import { BONE_NAMES, sided, type BoneName, type Side, type V3 } from '../characters/skeleton';
import { blendHand, handRotations, type HandPose } from './handPoses';
import { twoBoneIK } from './ik';
import { armProbes, boneArmProbes, meshArmProbes, penetration, requiredLift, type ContactEnv } from './contacts';

export interface RigBones {
  /** Character root (must be at identity transform while baking). */
  readonly root: THREE.Object3D;
  readonly bones: Readonly<Record<BoneName, THREE.Object3D>>;
  readonly bindPosition: Readonly<Record<BoneName, THREE.Vector3>>;
  readonly bindQuaternion: Readonly<Record<BoneName, THREE.Quaternion>>;
  /** Skinned body mesh, used to fit contact probes to the real arm shape. */
  readonly mesh?: THREE.SkinnedMesh;
  /**
   * All skinned meshes that make up the visible arm surface (skin, sleeves). Takes precedence
   * over `mesh` for contact probes when present.
   */
  readonly meshes?: readonly THREE.SkinnedMesh[];
  /**
   * Optional bones outside the contract (see characters/rigMapping.ts), each driven by copying
   * the local rotation of a contract bone. Requires identity rest rotations on both bones.
   */
  readonly followers?: Readonly<Record<string, { readonly bone: THREE.Object3D; readonly driver: BoneName; readonly weight?: number }>>;
}

export type PalmOrientation = 'down' | 'up' | 'inward';

export interface LimbGoal {
  /** End-effector target in character-local space (wrist / ankle). */
  readonly target: V3;
  /** Pole hint (elbow / knee direction) in character-local space. */
  readonly pole: V3;
  /** World orientation for the end bone after solving. */
  readonly palm?: PalmOrientation;
  /** Yaw (deg) applied to the end orientation; positive turns toward +X. */
  readonly yaw?: number;
  /** Pitch (deg) applied to the end orientation; positive tips fingers/toes down. */
  readonly pitch?: number;
}

export interface PoseSpec {
  /** Euler offsets in degrees (XYZ) applied on top of the bind rotation. */
  readonly rot?: Partial<Record<BoneName, V3>>;
  /** Hips local position. */
  readonly hips?: V3;
  readonly armL?: LimbGoal;
  readonly armR?: LimbGoal;
  readonly legL?: LimbGoal;
  readonly legR?: LimbGoal;
  /**
   * Explicit hand poses (animation/handPoses.ts). When set they replace any `rot` entry on that
   * hand's finger bones and drive the optional ring / little / tip joints directly instead of
   * letting them copy a contract finger.
   */
  readonly handL?: HandPose;
  readonly handR?: HandPose;
}

export interface BakedPose {
  readonly quats: Record<BoneName, THREE.Quaternion>;
  /** Local rotations of follower bones, by bone name. */
  readonly followerQuats: Record<string, THREE.Quaternion>;
  readonly hips: THREE.Vector3;
}

const DEG = Math.PI / 180;
const _e = new THREE.Euler();
const _q = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _pq = new THREE.Quaternion();
const _target = new THREE.Vector3();
const _pole = new THREE.Vector3();

export function mergePose(base: PoseSpec, over: PoseSpec): PoseSpec {
  const rot: Partial<Record<BoneName, V3>> = { ...(base.rot ?? {}) };
  for (const [k, v] of Object.entries(over.rot ?? {}) as [BoneName, V3][]) {
    const b = rot[k] ?? [0, 0, 0];
    rot[k] = [b[0] + v[0], b[1] + v[1], b[2] + v[2]];
  }
  return {
    rot,
    hips: over.hips ?? base.hips,
    armL: over.armL ?? base.armL,
    armR: over.armR ?? base.armR,
    legL: over.legL ?? base.legL,
    legR: over.legR ?? base.legR,
    handL: over.handL ?? base.handL,
    handR: over.handR ?? base.handR,
  } as PoseSpec;
}

/** World orientation of the end bone for a given palm convention. Character faces +Z, left = +X. */
function endOrientation(side: Side, palm: PalmOrientation, yawDeg: number, pitchDeg: number, out: THREE.Quaternion): THREE.Quaternion {
  const sx = side === 'L' ? 1 : -1;
  let x: THREE.Vector3;
  let y: THREE.Vector3;
  switch (palm) {
    case 'down':
      // fingers (local -Y) forward, palm (local -XÂ·sx) down
      x = new THREE.Vector3(0, sx, 0);
      y = new THREE.Vector3(0, 0, -1);
      break;
    case 'up':
      // fingers up, palm toward the body
      x = new THREE.Vector3(0, 0, sx);
      y = new THREE.Vector3(0, -1, 0);
      break;
    case 'inward':
      // fingers forward, palm facing the body midline (karate chop)
      x = new THREE.Vector3(sx, 0, 0);
      y = new THREE.Vector3(0, 0, -1);
      break;
  }
  const z = new THREE.Vector3().crossVectors(x, y);
  _m.makeBasis(x, y, z);
  out.setFromRotationMatrix(_m);
  const adjust = new THREE.Quaternion().setFromEuler(_e.set(pitchDeg * DEG, yawDeg * DEG, 0, 'YXZ'));
  return out.premultiply(adjust);
}

function footOrientation(yawDeg: number, pitchDeg: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.setFromEuler(_e.set(pitchDeg * DEG, yawDeg * DEG, 0, 'YXZ'));
}

function setWorldQuaternion(bone: THREE.Object3D, world: THREE.Quaternion): void {
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_pq);
    bone.quaternion.copy(_pq.invert().multiply(world));
  } else {
    bone.quaternion.copy(world);
  }
  bone.updateMatrixWorld(true);
}

/** Most the resolver may move a wrist target; beyond this the pose itself should be re-authored. */
const MAX_CONTACT_SHIFT = 0.12;
/** Wrist distance kept behind the table edge on lap↔table paths: fingers reach ~0.13 m beyond the wrist. */
const VIA_EDGE_CLEARANCE = 0.16;

/**
 * Contact corrections chosen for the previous baked key, per arm. Keys are baked in
 * time order, so warm-starting from (and biasing toward) the previous correction
 * keeps the elbow on the same side between neighbouring keys; otherwise the
 * interpolation between two independently optimised keys can swing it through the rim.
 */
interface Correction {
  readonly target: V3;
  readonly pole: V3;
  readonly pitch: number;
}
const ZERO: Correction = { target: [0, 0, 0], pole: [0, 0, 0], pitch: 0 };
const contactHints = new Map<Side, Correction>();

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/**
 * Local search over small goal adjustments (raise / lower / pull back the wrist,
 * swing the elbow via the pole) that minimises the overlap between the arm's probe
 * spheres and the contact boxes, preferring the previous key's correction.
 */
function resolveArmContacts(rig: RigBones, side: Side, goal: LimbGoal, env: ContactEnv): void {
  const meshes = rig.meshes ?? (rig.mesh ? [rig.mesh] : []);
  const arm = meshes.length ? meshArmProbes(meshes, side) : boneArmProbes(rig.bones, side);
  const hint = contactHints.get(side) ?? ZERO;
  const overlap = (g: LimbGoal) => {
    solveLimb(rig, 'arm', side, g);
    // Every score term is non-negative, so an overlap above the best score already loses.
    return penetration(armProbes(arm, rig.root, env.margin), env, bestScore);
  };
  const hinted = (s: number): LimbGoal => ({ ...goal, target: add(goal.target, hint.target, s), pole: add(goal.pole, hint.pole, s), pitch: (goal.pitch ?? 0) + hint.pitch * s });
  const hintTarget = add(goal.target, hint.target);
  const hintPole = add(goal.pole, hint.pole);
  // Penalise leaving the previous correction (continuity) and, more gently, the authored goal.
  const score = (g: LimbGoal, o: number) =>
    o +
    0.02 * dist(g.target, hintTarget) +
    0.004 * dist(g.pole, hintPole) +
    0.005 * dist(g.target, goal.target) +
    0.001 * dist(g.pole, goal.pole) +
    0.0003 * Math.abs((g.pitch ?? 0) - (goal.pitch ?? 0) - hint.pitch);

  let best = goal;
  let bestOverlap = Infinity;
  let bestScore = Infinity;
  const consider = (g: LimbGoal) => {
    if (dist(g.target, goal.target) > MAX_CONTACT_SHIFT) return false;
    const o = overlap(g);
    const s = score(g, o);
    if (s < bestScore - 1e-6) {
      best = g;
      bestScore = s;
      bestOverlap = o;
      return true;
    }
    return false;
  };
  for (const s of [0, 0.5, 1]) consider(hinted(s));
  if (bestOverlap > 1e-4) {
    // Coarse grid over the pole: elbow hanging below the edge, resting on the top, or flared out.
    const base = best;
    const [px0, py0, pz0] = base.pole;
    for (const dy of [-0.6, -0.3, 0, 0.3, 0.6]) {
      for (const dz of [-0.4, 0, 0.3]) {
        for (const sx of [1, 1.5]) consider({ ...base, pole: [px0 * sx, py0 + dy, pz0 + dz] });
      }
    }
  }
  // Greedy refinement of the wrist and pole.
  let step = 0.02;
  for (let i = 0; i < 32 && bestOverlap > 1e-4 && step > 0.002; i++) {
    const [tx, ty, tz] = best.target;
    const [px, py, pz] = best.pole;
    solveLimb(rig, 'arm', side, best);
    const lift = requiredLift(armProbes(arm, rig.root, env.margin), env);
    const from = best;
    let improved = false;
    for (const g of [
      { ...from, target: [tx, ty + (lift < 0 ? -step : step), tz] as V3 },
      { ...from, target: [tx, ty + step * 0.5, tz - step] as V3 },
      { ...from, target: [tx, ty + step * 0.5, tz + step] as V3 },
      { ...from, pole: [px, py + step * 8, pz] as V3 },
      { ...from, pole: [px, py - step * 8, pz - step * 5] as V3 },
      // Bend the wrist up so the fingers settle onto a surface instead of lifting the whole hand.
      { ...from, pitch: Math.max((goal.pitch ?? 0) - 30, (from.pitch ?? 0) - step * 250) },
    ]) {
      improved = consider(g) || improved;
    }
    if (!improved) step *= 0.5;
  }
  solveLimb(rig, 'arm', side, best);
  contactHints.set(side, { target: sub(best.target, goal.target), pole: sub(best.pole, goal.pole), pitch: (best.pitch ?? 0) - (goal.pitch ?? 0) });
}
function solveLimb(rig: RigBones, kind: 'arm' | 'leg', side: Side, goal: LimbGoal, env?: ContactEnv): void {
  if (kind === 'arm' && env) {
    resolveArmContacts(rig, side, goal, env);
    return;
  }
  const b = rig.bones;
  const chain =
    kind === 'arm'
      ? { root: b[sided('UpperArm', side)], mid: b[sided('LowerArm', side)], end: b[sided('Hand', side)] }
      : { root: b[sided('UpperLeg', side)], mid: b[sided('LowerLeg', side)], end: b[sided('Foot', side)] };
  _target.set(...goal.target);
  _pole.set(...goal.pole);
  rig.root.localToWorld(_target);
  rig.root.localToWorld(_pole);
  twoBoneIK.solve(chain, { target: _target, pole: _pole });
  const q = new THREE.Quaternion();
  if (kind === 'arm') endOrientation(side, goal.palm ?? 'down', goal.yaw ?? 0, goal.pitch ?? 0, q);
  else footOrientation(goal.yaw ?? 0, goal.pitch ?? 0, q);
  setWorldQuaternion(chain.end, q);
}

export function applyPose(rig: RigBones, pose: PoseSpec, env?: ContactEnv): void {
  for (const name of BONE_NAMES) {
    const bone = rig.bones[name];
    bone.position.copy(rig.bindPosition[name]);
    bone.quaternion.copy(rig.bindQuaternion[name]);
    const r = pose.rot?.[name];
    if (r) bone.quaternion.multiply(_q.setFromEuler(_e.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ')));
  }
  if (pose.hips) rig.bones.Hips.position.set(...pose.hips);
  const hands: Record<string, V3> = {
    ...(pose.handL ? handRotations('L', pose.handL) : {}),
    ...(pose.handR ? handRotations('R', pose.handR) : {}),
  };
  for (const [name, r] of Object.entries(hands)) {
    const bone = rig.bones[name as BoneName];
    if (!bone) continue;
    bone.quaternion.copy(rig.bindQuaternion[name as BoneName]).multiply(_q.setFromEuler(_e.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ')));
  }
  // Optional finger joints: posed explicitly by a hand pose, otherwise they copy their driver.
  for (const [name, f] of Object.entries(rig.followers ?? {})) {
    const r = hands[name];
    if (r) f.bone.quaternion.setFromEuler(_e.set(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'XYZ'));
    else f.bone.quaternion.identity().slerp(rig.bones[f.driver].quaternion, f.weight ?? 1);
  }
  rig.root.updateMatrixWorld(true);
  if (pose.legL) solveLimb(rig, 'leg', 'L', pose.legL);
  if (pose.legR) solveLimb(rig, 'leg', 'R', pose.legR);
  if (pose.armL) solveLimb(rig, 'arm', 'L', pose.armL, env);
  if (pose.armR) solveLimb(rig, 'arm', 'R', pose.armR, env);
}

export function bakePose(rig: RigBones, pose: PoseSpec, env?: ContactEnv): BakedPose {
  applyPose(rig, pose, env);
  const quats = {} as Record<BoneName, THREE.Quaternion>;
  for (const name of BONE_NAMES) quats[name] = rig.bones[name].quaternion.clone();
  const followerQuats: Record<string, THREE.Quaternion> = {};
  for (const [name, f] of Object.entries(rig.followers ?? {})) followerQuats[name] = f.bone.quaternion.clone();
  return { quats, followerQuats, hips: rig.bones.Hips.position.clone() };
}

/** Restores the bind pose on a rig. */
export function resetToBind(rig: RigBones): void {
  applyPose(rig, {});
}

export interface Keyframe {
  readonly t: number;
  readonly pose: PoseSpec;
}

/**
 * Builds an AnimationClip from posed keyframes. Quaternion keyframes are
 * hemisphere-aligned so interpolation never takes the long way round.
 */
const lerpN = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV = (a: V3, b: V3, t: number): V3 => [lerpN(a[0], b[0], t), lerpN(a[1], b[1], t), lerpN(a[2], b[2], t)];

function blendGoal(a: LimbGoal | undefined, b: LimbGoal | undefined, t: number, env?: ContactEnv): LimbGoal | undefined {
  if (!a || !b) return t < 0.5 ? a : b;
  let target = lerpV(a.target, b.target, t);
  const slab = env?.slab;
  if (slab) {
    // A hand moving between the lap (under the table) and the table top must go
    // round the front edge, not through the slab: route it via a point in front of the edge.
    const below = (g: LimbGoal) => g.target[1] < slab.bottom;
    const above = (g: LimbGoal) => g.target[1] > slab.top;
    if ((below(a) && above(b)) || (above(a) && below(b))) {
      // Path: start â†’ in front of the edge at the start's height â†’ same spot at the end's height â†’ end.
      const z = Math.min(a.target[2], b.target[2], slab.edgeZ - VIA_EDGE_CLEARANCE);
      const mx = (a.target[0] + b.target[0]) / 2;
      const height = (g: LimbGoal) => (above(g) ? Math.max(g.target[1], slab.top + 0.08) : g.target[1]);
      const path: V3[] = [a.target, [mx, height(a), z], [mx, height(b), z], b.target];
      const u = Math.min(0.9999, t) * (path.length - 1);
      const i = Math.floor(u);
      target = lerpV(path[i]!, path[i + 1]!, u - i);
    }
  }
  return {
    target,
    pole: lerpV(a.pole, b.pole, t),
    palm: t < 0.5 ? a.palm : b.palm,
    yaw: lerpN(a.yaw ?? 0, b.yaw ?? 0, t),
    pitch: lerpN(a.pitch ?? 0, b.pitch ?? 0, t),
  };
}

/** Pose between two authored poses: Euler offsets, hips and IK goals are interpolated linearly. */
export function blendPose(a: PoseSpec, b: PoseSpec, t: number, env?: ContactEnv): PoseSpec {
  const rot: Partial<Record<BoneName, V3>> = {};
  for (const name of new Set([...Object.keys(a.rot ?? {}), ...Object.keys(b.rot ?? {})]) as Set<BoneName>) {
    rot[name] = lerpV(a.rot?.[name] ?? [0, 0, 0], b.rot?.[name] ?? [0, 0, 0], t);
  }
  return {
    rot,
    hips: a.hips && b.hips ? lerpV(a.hips, b.hips, t) : (b.hips ?? a.hips),
    armL: blendGoal(a.armL, b.armL, t, env),
    armR: blendGoal(a.armR, b.armR, t, env),
    legL: blendGoal(a.legL, b.legL, t),
    legR: blendGoal(a.legR, b.legR, t),
    ...(a.handL && b.handL ? { handL: blendHand(a.handL, b.handL, t) } : { handL: t < 0.5 ? (a.handL ?? b.handL) : (b.handL ?? a.handL) }),
    ...(a.handR && b.handR ? { handR: blendHand(a.handR, b.handR, t) } : { handR: t < 0.5 ? (a.handR ?? b.handR) : (b.handR ?? a.handR) }),
  };
}

/**
 * With a contact environment, each segment gets in-between keys whose IK goals move in
 * straight lines and are contact-resolved. Plain quaternion interpolation between two
 * keys swings the hand along an arc that can dip through the table.
 */
function densify(keys: readonly Keyframe[], perSegment: number, env: ContactEnv): Keyframe[] {
  const out: Keyframe[] = [];
  keys.forEach((k, i) => {
    out.push(k);
    const next = keys[i + 1];
    if (!next) return;
    for (let s = 1; s <= perSegment; s++) {
      const t = s / (perSegment + 1);
      out.push({ t: lerpN(k.t, next.t, t), pose: blendPose(k.pose, next.pose, t, env) });
    }
  });
  return out;
}

/** Sets the rig to the pose the mixer shows between two baked keys (slerp / lerp at `t`). */
function applyInterpolated(rig: RigBones, a: BakedPose, b: BakedPose, t: number): void {
  for (const name of BONE_NAMES) {
    const qa = a.quats[name];
    const qb = b.quats[name];
    const q = rig.bones[name].quaternion.copy(qa);
    q.slerp(qa.dot(qb) < 0 ? _q.set(-qb.x, -qb.y, -qb.z, -qb.w) : qb, t);
  }
  for (const [n, f] of Object.entries(rig.followers ?? {})) f.bone.quaternion.copy(a.followerQuats[n]!).slerp(b.followerQuats[n]!, t);
  rig.bones.Hips.position.lerpVectors(a.hips, b.hips, t);
  rig.root.updateMatrixWorld(true);
}

/** Arm probe overlap with the contact boxes in the rig's current pose (both arms). */
function armOverlap(rig: RigBones, env: ContactEnv): number {
  const meshes = rig.meshes ?? (rig.mesh ? [rig.mesh] : []);
  let o = 0;
  for (const side of ['L', 'R'] as const) {
    const arm = meshes.length ? meshArmProbes(meshes, side) : boneArmProbes(rig.bones, side);
    o += penetration(armProbes(arm, rig.root, 0), env);
  }
  return o;
}

/**
 * Two keys can each be contact-free while the interpolation between them is not: the solver
 * may settle the elbow / wrist differently at neighbouring keys, and the slerp between those
 * solutions sweeps long fingers through a tile. Wherever the interpolated midpoint overlaps,
 * a real contact-resolved key is baked there (up to `depth` subdivisions).
 */
function refineContacts(rig: RigBones, keys: Keyframe[], baked: BakedPose[], env: ContactEnv, depth = 3): void {
  for (let pass = 0; pass < depth; pass++) {
    let inserted = 0;
    for (let i = keys.length - 2; i >= 0; i--) {
      applyInterpolated(rig, baked[i]!, baked[i + 1]!, 0.5);
      if (armOverlap(rig, env) <= 1e-4) continue;
      const mid: Keyframe = { t: (keys[i]!.t + keys[i + 1]!.t) / 2, pose: blendPose(keys[i]!.pose, keys[i + 1]!.pose, 0.5, env) };
      keys.splice(i + 1, 0, mid);
      baked.splice(i + 1, 0, bakePose(rig, mid.pose, env));
      inserted++;
    }
    if (!inserted) break;
  }
}

export function buildClip(rig: RigBones, name: string, authored: readonly Keyframe[], boneFilter?: readonly BoneName[], env?: ContactEnv): THREE.AnimationClip {
  const keys = env ? densify(authored, 6, env) : [...authored];
  contactHints.clear();
  const baked = keys.map((k) => bakePose(rig, k.pose, env));
  if (env) refineContacts(rig, keys, baked, env);
  const times = keys.map((k) => k.t);
  const tracks: THREE.KeyframeTrack[] = [];
  const names = boneFilter ?? BONE_NAMES;
  const quatTrack = (nodeName: string, pick: (b: BakedPose) => THREE.Quaternion) => {
    const values: number[] = [];
    let prev: THREE.Quaternion | null = null;
    for (const b of baked) {
      const q = pick(b).clone();
      if (prev && prev.dot(q) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
      values.push(q.x, q.y, q.z, q.w);
      prev = q;
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${nodeName}.quaternion`, times, values));
  };
  for (const bone of names) quatTrack(rig.bones[bone].name, (b) => b.quats[bone]);
  for (const [name, f] of Object.entries(rig.followers ?? {})) {
    if (names.includes(f.driver)) quatTrack(f.bone.name, (b) => b.followerQuats[name]!);
  }
  if (!boneFilter || boneFilter.includes('Hips')) {
    const values = baked.flatMap((b) => [b.hips.x, b.hips.y, b.hips.z]);
    tracks.push(new THREE.VectorKeyframeTrack(`${rig.bones.Hips.name}.position`, times, values));
  }
  resetToBind(rig);
  return new THREE.AnimationClip(name, keys[keys.length - 1]?.t ?? 0, tracks);
}
