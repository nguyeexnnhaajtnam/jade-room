/**
 * Inverse-kinematics interfaces.
 *
 * Phase 01 uses the analytic two-bone solver to AUTHOR arm poses (hands resting
 * on the table, reaching for the wall / discard area). Runtime IK for exact
 * tile pickup is prepared through `IKChain`/`IKSolver` but not yet driven per frame.
 */
import * as THREE from 'three';

export interface IKChain {
  /** e.g. UpperArm */
  readonly root: THREE.Object3D;
  /** e.g. LowerArm */
  readonly mid: THREE.Object3D;
  /** e.g. Hand (the effector) */
  readonly end: THREE.Object3D;
}

export interface IKGoal {
  /** World-space target for the end effector. */
  readonly target: THREE.Vector3;
  /** World-space hint the middle joint bends toward (elbow / knee direction). */
  readonly pole: THREE.Vector3;
  /** 0..1 blend between current pose and solved pose. */
  readonly weight?: number;
}

export interface IKSolver {
  solve(chain: IKChain, goal: IKGoal): void;
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _poleDir = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _wq = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _orig = new THREE.Quaternion();

/** Rotates `bone` (in world space) so the direction from->to becomes from->desired. */
function aimBone(bone: THREE.Object3D, from: THREE.Vector3, current: THREE.Vector3, desired: THREE.Vector3, weight: number): void {
  _from.subVectors(current, from).normalize();
  _to.subVectors(desired, from).normalize();
  if (_from.lengthSq() < 1e-12 || _to.lengthSq() < 1e-12) return;
  _q.setFromUnitVectors(_from, _to);
  if (weight < 1) _q.slerp(_orig.identity(), 1 - weight);
  bone.getWorldQuaternion(_wq);
  _wq.premultiply(_q);
  if (bone.parent) {
    bone.parent.getWorldQuaternion(_pq);
    _wq.premultiply(_pq.invert());
  }
  bone.quaternion.copy(_wq);
  bone.updateMatrixWorld(true);
}

/** Analytic two-bone IK with pole vector. Mutates local quaternions of root & mid. */
export const twoBoneIK: IKSolver = {
  solve(chain, goal) {
    const weight = goal.weight ?? 1;
    chain.root.updateWorldMatrix(true, true);
    chain.root.getWorldPosition(_a);
    chain.mid.getWorldPosition(_b);
    chain.end.getWorldPosition(_c);

    const lab = _a.distanceTo(_b);
    const lbc = _b.distanceTo(_c);
    const reach = lab + lbc;
    _dir.subVectors(goal.target, _a);
    let dist = _dir.length();
    if (dist < 1e-6) return;
    _dir.divideScalar(dist);
    dist = THREE.MathUtils.clamp(dist, Math.abs(lab - lbc) + 1e-4, reach - 1e-4);

    // Elbow position on the circle defined by the two bone lengths, pushed toward the pole.
    const x = (lab * lab - lbc * lbc + dist * dist) / (2 * dist);
    const h = Math.sqrt(Math.max(0, lab * lab - x * x));
    _poleDir.subVectors(goal.pole, _a);
    _poleDir.addScaledVector(_dir, -_poleDir.dot(_dir));
    if (_poleDir.lengthSq() < 1e-10) _poleDir.set(0, -1, 0).addScaledVector(_dir, -_dir.y);
    _poleDir.normalize();
    _elbow.copy(_a).addScaledVector(_dir, x).addScaledVector(_poleDir, h);

    aimBone(chain.root, _a, _b, _elbow, weight);

    chain.mid.getWorldPosition(_b);
    chain.end.getWorldPosition(_c);
    const clampedTarget = _to.copy(_a).addScaledVector(_dir, dist).clone();
    aimBone(chain.mid, _b, _c, clampedTarget, weight);
  },
};

/** Named attachment points on a rig, for future tile pickup / held props. */
export interface AttachmentPoints {
  readonly handL: THREE.Object3D;
  readonly handR: THREE.Object3D;
}
