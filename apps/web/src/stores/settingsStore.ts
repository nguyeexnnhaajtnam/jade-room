import { create } from 'zustand';
import { isTileSkinId, type TileSkinId } from '../mahjong/tileSkins';

export type QualityLevel = 'low' | 'medium' | 'high';
export type CameraMode = 'shoulder' | 'firstPerson' | 'tactical';

export interface QualityPreset {
  readonly dpr: readonly [number, number];
  readonly antialias: boolean;
  readonly shadows: boolean;
  readonly shadowMapSize: number;
  readonly filmGrain: boolean;
  readonly extraLights: boolean;
  readonly animatedWindow: boolean;
  readonly anisotropy: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualityPreset> = {
  low: { dpr: [0.6, 1], antialias: false, shadows: false, shadowMapSize: 512, filmGrain: false, extraLights: false, animatedWindow: false, anisotropy: 2 },
  medium: { dpr: [0.8, 1.5], antialias: true, shadows: true, shadowMapSize: 1024, filmGrain: true, extraLights: false, animatedWindow: true, anisotropy: 4 },
  high: { dpr: [1, 2], antialias: true, shadows: true, shadowMapSize: 2048, filmGrain: true, extraLights: true, animatedWindow: true, anisotropy: 8 },
};

function defaultQuality(): QualityLevel {
  if (typeof navigator === 'undefined') return 'medium';
  // ?quality=low|medium|high overrides the default (weak devices, automated tests).
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('quality') : null;
  if (q === 'low' || q === 'medium' || q === 'high') return q;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  return mobile ? 'low' : 'medium';
}

export interface SettingsStore {
  tileSkin: TileSkinId;
  setTileSkin(skin: TileSkinId): void;
  quality: QualityLevel;
  muted: boolean;
  volume: number;
  cameraMode: CameraMode;
  /** Incremented to request a camera reset. */
  cameraResetToken: number;
  showPerf: boolean;
  setQuality(q: QualityLevel): void;
  toggleMute(): void;
  setVolume(v: number): void;
  setCameraMode(m: CameraMode): void;
  resetCamera(): void;
  togglePerf(): void;
}

const TILE_SKIN_KEY = 'jade.tileSkin';

function savedTileSkin(): TileSkinId {
  try {
    const saved = localStorage.getItem(TILE_SKIN_KEY);
    if (isTileSkinId(saved)) return saved;
  } catch {
    // The skin still works in this tab when storage is unavailable.
  }
  return 'jade';
}

export const useSettingsStore = create<SettingsStore>((set) => ({
  tileSkin: savedTileSkin(),
  setTileSkin: (tileSkin) => {
    set({ tileSkin });
    try { localStorage.setItem(TILE_SKIN_KEY, tileSkin); } catch { /* storage unavailable */ }
  },
  quality: defaultQuality(),
  muted: false,
  volume: 0.7,
  cameraMode: 'shoulder',
  cameraResetToken: 0,
  showPerf: Boolean(import.meta.env?.DEV),
  setQuality: (quality) => set({ quality }),
  toggleMute: () => set((s) => ({ muted: !s.muted })),
  setVolume: (v) => set({ volume: Math.min(1, Math.max(0, v)) }),
  setCameraMode: (cameraMode) => set({ cameraMode }),
  resetCamera: () => set((s) => ({ cameraResetToken: s.cameraResetToken + 1, cameraMode: 'shoulder' })),
  togglePerf: () => set((s) => ({ showPerf: !s.showPerf })),
}));
