/** In-canvas sampler that reads WebGLRenderer.info after each frame. */
import { useFrame, useThree } from '@react-three/fiber';
import { useRef } from 'react';
import { usePerfStore } from './perfStore';

export function PerfProbe() {
  const gl = useThree((s) => s.gl);
  const acc = useRef({ frames: 0, time: 0, worst: 0, last: performance.now() });
  useFrame(() => {
    const now = performance.now();
    const a = acc.current;
    const dt = now - a.last;
    a.last = now;
    if (dt > 250) return; // tab was hidden/paused; ignore the gap
    a.frames++;
    a.time += dt;
    a.worst = Math.max(a.worst, dt);
    if (a.time >= 250) {
      // render.* refers to the previous frame (info resets at the start of each render).
      const info = gl.info;
      usePerfStore.setState({
        fps: (a.frames * 1000) / a.time,
        frameMs: a.time / a.frames,
        worstFrameMs: a.worst,
        drawCalls: info.render.calls,
        triangles: info.render.triangles,
        geometries: info.memory.geometries,
        textures: info.memory.textures,
        programs: info.programs?.length ?? 0,
        dpr: gl.getPixelRatio(),
      });
      a.frames = 0;
      a.time = 0;
      a.worst = 0;
    }
  });
  return null;
}
