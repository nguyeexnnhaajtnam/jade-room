import * as THREE from 'three';
import type { Seat } from '@jade/shared';
import { getRig } from '../characters/rigRegistry';
import { useSettingsStore } from '../stores/settingsStore';
import { drawnTileHeight, visualState } from '../stores/visualStore';

const palmOffset = new THREE.Vector3(0.022, -0.073, 0.01);
const palmRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.PI / 2);
const gripPosition = new THREE.Vector3();
const gripRotation = new THREE.Quaternion();

/** Updates the draw tile's render pose. False means it is still in the wall. */
export function drawTilePose(seat: Seat, now: number, position: THREE.Vector3, rotation: THREE.Quaternion): boolean {
  const draw = visualState.draws.get(seat);
  if (!draw) return true;
  const rig = getRig(seat);
  const handVisible = seat !== 0 || useSettingsStore.getState().cameraMode !== 'firstPerson';
  if (handVisible && rig?.rightHand && rig.animator.current === 'draw') {
    const time = rig.animator.currentTime;
    if (time < 0.62) return false;
    if (time < 1.15) {
      rig.rightHand.localToWorld(gripPosition.copy(palmOffset));
      rig.rightHand.getWorldQuaternion(gripRotation).multiply(palmRotation);
      const release = THREE.MathUtils.smoothstep(time, 0.99, 1.15);
      position.lerp(gripPosition, 1 - release);
      rotation.slerp(gripRotation, 1 - release);
      return true;
    }
    visualState.draws.delete(seat);
    return true;
  }
  const height = drawnTileHeight(seat, now);
  if (height === null) return false;
  position.y += height;
  return true;
}
