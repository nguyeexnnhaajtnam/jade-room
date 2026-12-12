import * as THREE from 'three';
import { kindUvOffset } from './tileResources';
import type { TilePlacement } from './layout';

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3(1, 1, 1);
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

export function placementQuaternion(p: TilePlacement, out = new THREE.Quaternion()): THREE.Quaternion {
  return out.setFromEuler(_e.set(p.pitch, p.yaw, 0, 'YXZ'));
}

export function setInstance(mesh: THREE.InstancedMesh, i: number, p: TilePlacement): void {
  placementQuaternion(p, _q);
  _p.set(...p.position);
  mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
}

export function setInstanceTRS(mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3, quat: THREE.Quaternion): void {
  mesh.setMatrixAt(i, _m.compose(pos, quat, _s));
}

export function hideInstance(mesh: THREE.InstancedMesh, i: number): void {
  mesh.setMatrixAt(i, ZERO);
}

export function setKind(attr: THREE.InstancedBufferAttribute, i: number, kind: number): void {
  const [u, v] = kindUvOffset(kind);
  attr.setXY(i, u, v);
}
