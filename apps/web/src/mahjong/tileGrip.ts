import * as THREE from 'three';
import type { Seat } from '@jade/shared';
import { getRig } from '../characters/rigRegistry';
import { visualState } from '../stores/visualStore';

const gripRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
const gripPosition = new THREE.Vector3();
const gripQuaternion = new THREE.Quaternion();

/** The tile sits on the palm side of the right hand, between the curled fingers and thumb. */
export function tileGrip(seat: Seat, clip: 'draw' | 'discard', pos: THREE.Vector3, quat: THREE.Quaternion): boolean {
  const rig = getRig(seat);
  if (rig?.animator.current !== clip || !rig.rightHand) return false;
  rig.rightHand.localToWorld(pos.set(0.025, -0.072, 0));
  rig.rightHand.getWorldQuaternion(quat).multiply(gripRotation);
  return true;
}

export function drawTilePose(seat: Seat, now: number, pos: THREE.Vector3, quat: THREE.Quaternion): void {
  const draw = visualState.draws.get(seat);
  if (!draw) return;
  const elapsed = now - draw.startMs;
  if (elapsed >= 1150 || !tileGrip(seat, 'draw', gripPosition, gripQuaternion)) {
    visualState.draws.delete(seat);
    return;
  }
  if (elapsed < 650) {
    const reach = THREE.MathUtils.smoothstep(elapsed, 450, 650);
    pos.set(...draw.from).lerp(gripPosition, reach);
    quat.slerp(gripQuaternion, reach);
    return;
  }
  const grip = 1 - THREE.MathUtils.smoothstep(elapsed, 1000, 1150);
  pos.lerp(gripPosition, grip);
  quat.slerp(gripQuaternion, grip);
}
