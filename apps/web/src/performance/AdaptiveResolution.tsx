/**
 * Adaptive device pixel ratio inside the active preset's [min, max] range,
 * driven by drei's PerformanceMonitor (frame-rate based).
 */
import { PerformanceMonitor } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useRef } from 'react';

export function AdaptiveResolution({ range }: { range: readonly [number, number] }) {
  const setDpr = useThree((s) => s.setDpr);
  const factor = useRef(1);
  const apply = () => {
    const device = Math.min(window.devicePixelRatio || 1, range[1]);
    const lo = Math.min(range[0], device);
    setDpr(Math.round((lo + (device - lo) * factor.current) * 100) / 100);
  };
  useEffect(apply, [range]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <PerformanceMonitor
      bounds={(refresh) => (refresh > 90 ? [55, 85] : [45, 58])}
      flipflops={6}
      factor={1}
      onChange={({ factor: f }) => {
        factor.current = f;
        apply();
      }}
    />
  );
}
