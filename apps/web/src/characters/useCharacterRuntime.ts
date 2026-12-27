/** Shared runtime glue for any character rig: mixer updates, game-event animation, player fade. */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect } from 'react';
import * as THREE from 'three';
import type { CharacterAnimator } from '../animation/CharacterAnimator';
import type { Seat } from '@jade/shared';
import { DISCARD_ROW_Z, TABLE_TOP_Y, handSlot, seatToWorld } from '../mahjong/layout';
import { gameEvents } from '../stores/events';
import { damp, segmentHitsSphere, type V3 } from '../camera/cameraMath';
import { animCost } from '../animation/animCost';
import { INSPECT } from '../inspect/inspectParams';

const PLAYER_SEAT: Seat = 0;
const _v = new THREE.Vector3();

/** Points that must stay readable: own hand (ends + centre), every discard zone, the table centre. */
const IMPORTANT_POINTS: V3[] = [
  ...[0, 7, 13].map((i) => handSlot(PLAYER_SEAT, i, 14, false).position as V3),
  ...([0, 1, 2, 3] as Seat[]).map((s) => seatToWorld(s, [0, TABLE_TOP_Y, DISCARD_ROW_Z[1]]) as V3),
  [0, TABLE_TOP_Y, 0],
];

interface Occluder {
  readonly bone: THREE.Object3D;
  readonly radius: number;
  readonly offset: V3;
}

/**
 * Keeps the player's own body from hiding gameplay information: when the
 * head/shoulders sit between the camera and the hand, the body fades to a ghost.
 */
export function useCharacterRuntime(
  seat: Seat,
  animator: CharacterAnimator,
  bones: Record<string, THREE.Object3D | undefined>,
  materials: readonly THREE.Material[],
): void {
  const camera = useThree((s) => s.camera);

  useEffect(() => {
    if (INSPECT.pose) animator.freeze(INSPECT.pose, INSPECT.poseAt);
  }, [animator]);

  useEffect(
    () =>
      gameEvents.on((e) => {
        if (e.type === 'animate' && e.seat === seat) animator.play(e.clip);
      }),
    [seat, animator],
  );

  // Review captures (?studio) show the body as modelled: no occlusion fade.
  const occluders: Occluder[] =
    seat === PLAYER_SEAT && !INSPECT.studio
      ? (
          [
            ['Head', 0.13, [0, 0.1, 0.0]],
            ['Neck', 0.075, [0, 0.03, 0]],
            ['Spine2', 0.17, [0, 0.07, 0]],
            ['UpperArm_L', 0.08, [0, 0, 0]],
            ['UpperArm_R', 0.08, [0, 0, 0]],
          ] as const
        )
          .filter(([name]) => bones[name])
          .map(([name, radius, offset]) => ({ bone: bones[name]!, radius, offset: offset as unknown as V3 }))
      : [];

  useFrame((_, rawDt) => {
    const dt = Math.min(rawDt, 0.1);
    const t0 = performance.now();
    animator.update(dt);
    animCost.ms += performance.now() - t0;
    animCost.calls++;
    if (occluders.length === 0) return;
    const cam: V3 = [camera.position.x, camera.position.y, camera.position.z];
    const samples = IMPORTANT_POINTS;
    let blocked = false;
    for (const o of occluders) {
      o.bone.updateWorldMatrix(true, false);
      o.bone.localToWorld(_v.set(...o.offset));
      const c: V3 = [_v.x, _v.y, _v.z];
      if (samples.some((s) => segmentHitsSphere(cam, s, c, o.radius))) {
        blocked = true;
        break;
      }
    }
    for (const m of materials) {
      const next = damp(m.opacity, blocked ? 0.08 : 1, 8, dt);
      m.opacity = next > 0.995 ? 1 : next;
      const transparent = m.opacity < 1;
      if (m.transparent !== transparent) {
        m.transparent = transparent;
        m.needsUpdate = true;
      }
    }
  });
}
