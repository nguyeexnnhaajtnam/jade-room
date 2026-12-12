/**
 * Lighting budget: ONE shadow-casting light (the tungsten pendant over the table).
 * Everything else is cheap, non-shadowed fill: hemisphere ambience, neon spill
 * from the windows, and (High preset only) shrine + door glow.
 */
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { QualityPreset } from '../stores/settingsStore';

export function Lighting({ preset }: { preset: QualityPreset }) {
  const spot = useRef<THREE.SpotLight>(null);
  const neonRed = useRef<THREE.PointLight>(null);
  const target = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.set(0, 0.76, 0);
    return o;
  }, []);

  useEffect(() => {
    const s = spot.current;
    if (!s) return;
    s.target = target;
    s.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
    s.shadow.bias = -0.0004;
    s.shadow.normalBias = 0.02;
    s.shadow.camera.near = 0.3;
    s.shadow.camera.far = 4.5;
    s.shadow.radius = 3;
    s.shadow.map?.dispose();
    s.shadow.map = null as unknown as THREE.WebGLRenderTarget;
  }, [preset.shadowMapSize, target]);

  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    if (neonRed.current) {
      const flick = Math.sin(t.current * 21) > -0.6 || Math.sin(t.current * 0.9) < 0.8;
      neonRed.current.intensity = flick ? 2.2 : 0.9;
    }
  });

  return (
    <>
      <primitive object={target} />
      <hemisphereLight args={['#4a5a68', '#7a5c40', 1.2]} />
      <spotLight
        ref={spot}
        position={[0, 1.98, 0]}
        angle={0.95}
        penumbra={0.75}
        intensity={15}
        decay={2}
        distance={7}
        color="#ffbf80"
        castShadow={preset.shadows}
      />
      {/*
        Bounce off the lit felt: the pendant puts a bright pool on the table, which in a real room
        throws soft light back up onto the players' faces and hands. Without it the brow and the
        table-facing side of each face fall into the lamp's shadow. Warm-green, low, unshadowed;
        it lifts faces without flattening the night mood (the room beyond the table stays dark).
      */}
      <pointLight position={[0, 0.95, 0]} intensity={1.6} decay={2} distance={2.2} color="#e8d6a0" />
      {/* Soft bounce from the lamp lighting up the upper room */}
      <pointLight position={[0, 2.1, 0]} intensity={4.5} decay={1.6} distance={10} color="#ffb36b" />
      {/* Neon spill through the windows */}
      <pointLight ref={neonRed} position={[-1.35, 1.7, -2.6]} intensity={2.2} decay={2} distance={5} color="#ff3040" />
      <pointLight position={[1.45, 1.7, -2.6]} intensity={1.8} decay={2} distance={5} color="#30ff90" />
      {preset.extraLights && (
        <>
          <pointLight position={[0.05, 2.45, -2.7]} intensity={0.8} decay={2} distance={2.5} color="#ff3a20" />
          <pointLight position={[3.3, 1.5, -0.9]} intensity={0.9} decay={2} distance={3} color="#ffc070" />
          <pointLight position={[-3.1, 1.2, -0.6]} intensity={0.5} decay={2} distance={2.5} color="#6fa0d0" />
        </>
      )}
    </>
  );
}
