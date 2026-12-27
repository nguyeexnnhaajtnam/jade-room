import { useThree } from '@react-three/fiber';
import { createContext, useContext, useLayoutEffect, type ReactNode } from 'react';
import { useDisposable } from '../performance/useDisposable';
import { useSettingsStore } from '../stores/settingsStore';
import { createAtlasCanvas } from './tileArt';
import { createTileResources, type TileResources } from './tileResources';
import { TILE_SKINS } from './tileSkins';

const Ctx = createContext<TileResources | null>(null);

/** Owns the shared tile geometry/material/atlas for everything under it. */
export function TileResourcesProvider({ anisotropy, children }: { anisotropy: number; children: ReactNode }) {
  const gl = useThree((s) => s.gl);
  const skin = useSettingsStore((s) => s.tileSkin);
  const res = useDisposable(() => createTileResources(Math.min(anisotropy, gl.capabilities.getMaxAnisotropy())), [gl, anisotropy]);
  useLayoutEffect(() => {
    const appearance = TILE_SKINS[skin];
    res.atlas.image = createAtlasCanvas(appearance);
    res.atlas.needsUpdate = true;
    res.material.roughness = appearance.roughness;
  }, [res, skin]);
  return <Ctx.Provider value={res}>{children}</Ctx.Provider>;
}

export function useTileResources(): TileResources {
  const r = useContext(Ctx);
  if (!r) throw new Error('useTileResources must be used inside <TileResourcesProvider>');
  return r;
}
