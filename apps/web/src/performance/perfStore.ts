import { create } from 'zustand';

/** Renderer statistics sampled ~4×/s. Values are MEASURED by WebGLRenderer.info; no GPU memory estimates. */
export interface PerfSample {
  fps: number;
  frameMs: number;
  worstFrameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  dpr: number;
}

export const usePerfStore = create<PerfSample>(() => ({
  fps: 0,
  frameMs: 0,
  worstFrameMs: 0,
  drawCalls: 0,
  triangles: 0,
  geometries: 0,
  textures: 0,
  programs: 0,
  dpr: 1,
}));
