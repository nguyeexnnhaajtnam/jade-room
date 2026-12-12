import { useThree } from '@react-three/fiber';
import { createContext, useContext, type ReactNode } from 'react';
import { useDisposable } from '../performance/useDisposable';
import { createTileResources, type TileResources } from './tileResources';

const Ctx = createContext<TileResources | null>(null);

/** Owns the shared tile geometry/material/atlas for everything under it. */
export function TileResourcesProvider({ anisotropy, children }: { anisotropy: number; children: ReactNode }) {
  const gl = useThree((s) => s.gl);
  const res = useDisposable(() => createTileResources(Math.min(anisotropy, gl.capabilities.getMaxAnisotropy())), [gl, anisotropy]);
  return <Ctx.Provider value={res}>{children}</Ctx.Provider>;
}

export function useTileResources(): TileResources {
  const r = useContext(Ctx);
  if (!r) throw new Error('useTileResources must be used inside <TileResourcesProvider>');
  return r;
}
