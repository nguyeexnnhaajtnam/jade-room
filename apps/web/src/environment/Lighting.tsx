/** Soft room lighting and neon spill from the windows. */
import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { QualityPreset } from '../stores/settingsStore';

export function Lighting({ preset }: { preset: QualityPreset }) {
  const neonRed = useRef<THREE.PointLight>(null);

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
      <hemisphereLight args={['#bdb6a5', '#655247', 1.45]} />
      <directionalLight position={[-2, 4, 3]} intensity={0.7} color="#ffe4bb" />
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
