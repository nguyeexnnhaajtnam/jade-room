/**
 * Neutral character-review lighting (?studio). Model evaluation only: never used in gameplay.
 *
 * A classic three-point rig whose lights orbit with the camera, so every view (front, side,
 * rear) of every character is lit the same way: a soft white key 35 degrees to the camera's
 * left and above, a weaker fill to its right at eye level, a rim from behind, and a neutral
 * grey hemisphere. All lights are pure white (no warm/cool cast); exposure is fixed in
 * GameScene (Neutral tone mapping, exposure 1). Nothing here hides geometry: the key casts the
 * only shadow and the fill is kept at a ratio of about 1:3 so form stays readable.
 */
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { QualityPreset } from '../stores/settingsStore';

/** Where the rig points: the current review subject (set by the review camera each frame). */
export const studioFocus = new THREE.Vector3(0, 1.0, 0);

const KEY = { az: -35, el: 35, dist: 3.2, intensity: 2.6 };
const FILL = { az: 40, el: 8, dist: 3.2, intensity: 0.9 };
const RIM = { az: 165, el: 40, dist: 3.2, intensity: 1.6 };

const _dir = new THREE.Vector3();
function place(light: THREE.Object3D, cam: THREE.Camera, spec: { az: number; el: number; dist: number }): void {
  // Camera bearing around the focus, in the horizontal plane.
  _dir.subVectors(cam.position, studioFocus);
  const base = Math.atan2(_dir.x, _dir.z);
  const az = base + (spec.az * Math.PI) / 180;
  const el = (spec.el * Math.PI) / 180;
  light.position.set(
    studioFocus.x + Math.sin(az) * Math.cos(el) * spec.dist,
    studioFocus.y + Math.sin(el) * spec.dist,
    studioFocus.z + Math.cos(az) * Math.cos(el) * spec.dist,
  );
}

export function StudioLighting({ preset }: { preset: QualityPreset }) {
  const camera = useThree((s) => s.camera);
  const key = useRef<THREE.DirectionalLight>(null);
  const fill = useRef<THREE.DirectionalLight>(null);
  const rim = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);

  useEffect(() => {
    for (const l of [key.current, fill.current, rim.current]) if (l) l.target = target;
    const k = key.current;
    if (!k) return;
    k.shadow.mapSize.set(2048, 2048);
    k.shadow.bias = -0.0003;
    k.shadow.normalBias = 0.015;
    k.shadow.radius = 4;
    const c = k.shadow.camera;
    c.left = -2.2;
    c.right = 2.2;
    c.top = 2.2;
    c.bottom = -2.2;
    c.near = 0.1;
    c.far = 9;
    c.updateProjectionMatrix();
  }, [target]);

  useFrame(() => {
    target.position.copy(studioFocus);
    target.updateMatrixWorld();
    if (key.current) place(key.current, camera, KEY);
    if (fill.current) place(fill.current, camera, FILL);
    if (rim.current) place(rim.current, camera, RIM);
  });

  return (
    <>
      <primitive object={target} />
      <hemisphereLight args={['#ffffff', '#6b6b6b', 0.75]} />
      <directionalLight ref={key} intensity={KEY.intensity} color="#ffffff" castShadow={preset.shadows} />
      <directionalLight ref={fill} intensity={FILL.intensity} color="#ffffff" />
      <directionalLight ref={rim} intensity={RIM.intensity} color="#ffffff" />
    </>
  );
}

/** Neutral grey floor that catches the key's shadow; background colour is set in GameScene. */
export function StudioFloor() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[30, 30]} />
      <meshStandardMaterial color="#8c8c8c" roughness={0.95} metalness={0} />
    </mesh>
  );
}
