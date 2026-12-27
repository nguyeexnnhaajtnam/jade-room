import { useEffect, useRef } from 'react';
import { drawTileFace } from '../mahjong/tileArt';
import { TILE_SKINS } from '../mahjong/tileSkins';
import { useSettingsStore } from '../stores/settingsStore';

/** Small 2D rendering of a tile face (same artwork as the 3D atlas). */
export function TileGlyph({ kind, width = 36 }: { kind: number; width?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const skin = useSettingsStore((s) => TILE_SKINS[s.tileSkin]);
  const height = Math.round((width * 4) / 3);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = width * dpr;
    c.height = height * dpr;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    drawTileFace(ctx, kind, 0, 0, c.width, c.height, skin);
  }, [kind, width, height, skin]);
  return <canvas ref={ref} className="tile-glyph" style={{ width, height, boxShadow: `0 0 0 1px #0008, 0 2px 0 3px ${skin.back}` }} aria-hidden />;
}
