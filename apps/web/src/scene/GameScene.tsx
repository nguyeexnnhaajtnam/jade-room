/**
 * The 3D canvas. Lazy-loaded by App so the HUD/loading screen appear before
 * the Three.js bundle is parsed.
 */
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { CameraRig } from '../camera/CameraRig';
import { CharacterSlot } from '../characters/CharacterSlot';
import { QUATERNIUS_ON, withQuaternius } from '../characters/quaterniusCast';
import { Lighting } from '../environment/Lighting';
import { Room } from '../environment/Room';
import { StudioFloor, StudioLighting, studioFocus } from '../environment/StudioLighting';
import { INSPECT } from '../inspect/inspectParams';
import { InspectStage } from '../inspect/InspectStage';
import { PlayerHand } from '../interaction/PlayerHand';
import { MahjongTable } from '../mahjong/MahjongTable';
import { DiscardTiles, ExposedTiles, OpponentHands, WallTiles } from '../mahjong/TableTiles';
import { useLineup } from '../net/lineup';
import { useNetStore } from '../net/netStore';
import { TileResourcesProvider } from '../mahjong/TileResourcesContext';
import { TurnMarker } from '../mahjong/TurnMarker';
import { AdaptiveResolution } from '../performance/AdaptiveResolution';
import { PerfProbe } from '../performance/PerfProbe';
import { QUALITY_PRESETS, useSettingsStore } from '../stores/settingsStore';
import { Nameplates } from '../ui/Nameplates';

/** Studio lights aim at the ?cam target (seated review shots) or the table. */
if (INSPECT.studio && !INSPECT.standing) {
  const v = (typeof location !== 'undefined' ? new URLSearchParams(location.search).get('cam') ?? '' : '').split(',').map(Number);
  if (v.length >= 6 && v.every(Number.isFinite)) studioFocus.set(v[3]!, v[4]!, v[5]!);
  else studioFocus.set(0, 0.9, 0);
}

function usePageHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden);
  useEffect(() => {
    const on = () => setHidden(document.hidden);
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return hidden;
}

/** Optional frame cap (?fps=N): battery saver on weak devices, and keeps automated tests responsive. */
const FPS_CAP = (() => {
  const v = typeof location !== 'undefined' ? Number(new URLSearchParams(location.search).get('fps')) : 0;
  return Number.isFinite(v) && v >= 1 && v <= 60 ? v : 0;
})();

const SHOW_MENU_CAST = (() => {
  if (typeof location === 'undefined') return false;
  const query = new URLSearchParams(location.search);
  return ['view', 'pose', 'asset', 'glb', 'clean', 'cam', 'studio', 'solo', 'inspect']
    .some((parameter) => query.has(parameter));
})();

function FrameLimiter({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const t = window.setInterval(() => invalidate(), 1000 / fps);
    return () => window.clearInterval(t);
  }, [fps, invalidate]);
  return null;
}

/**
 * Reveals characters one per frame. Each one bakes its clips on first mount, so mounting
 * the whole table at once would freeze the page.
 */
function useStaggered(active: boolean, total: number): number {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (!active || shown >= total) return;
    const t = window.setTimeout(() => setShown(shown + 1), 16);
    return () => window.clearTimeout(t);
  }, [active, shown, total]);
  return shown;
}

export default function GameScene() {
  const quality = useSettingsStore((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const hidden = usePageHidden();
  const lineup = useLineup();
  const inRoom = useNetStore((s) => s.room !== null);
  const showCast = inRoom || SHOW_MENU_CAST;
  const castShown = useStaggered(showCast || QUATERNIUS_ON, lineup.length);

  return (
    <Canvas
      // Antialiasing is fixed at context creation: remount when it changes.
      key={preset.antialias ? 'aa' : 'no-aa'}
      className="scene"
      frameloop={hidden ? 'never' : FPS_CAP ? 'demand' : 'always'}
      dpr={[preset.dpr[0], preset.dpr[1]]}
      shadows={preset.shadows ? { type: THREE.PCFShadowMap } : false}
      camera={{ fov: 50, near: 0.05, far: 40, position: [0.45, 1.6, 1.4] }}
      gl={{
        antialias: preset.antialias,
        powerPreference: 'high-performance',
        alpha: false,
        stencil: false,
      }}
      onCreated={({ gl }) => {
        // Review studio: neutral tone curve, fixed exposure (no filmic contrast or warm grade).
        gl.toneMapping = INSPECT.studio ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = INSPECT.studio ? 1.0 : 1.05;
      }}
    >
      {INSPECT.studio ? (
        <>
          <color attach="background" args={['#7a7b7d']} />
          <StudioLighting preset={preset} />
          <StudioFloor />
        </>
      ) : (
        <>
          <color attach="background" args={['#060708']} />
          <fog attach="fog" args={['#0b0908', 6, 18]} />
          <Lighting preset={preset} />
        </>
      )}
      <Room animate={preset.animatedWindow} chairs={!INSPECT.standing} studio={INSPECT.studio} />
      {INSPECT.standing ? (
        <InspectStage />
      ) : (
        <>
          <MahjongTable />
          <TileResourcesProvider anisotropy={preset.anisotropy}>
            <WallTiles />
            <OpponentHands />
            <DiscardTiles />
            <ExposedTiles />
            <PlayerHand />
          </TileResourcesProvider>
          <TurnMarker />
          {(showCast || QUATERNIUS_ON) && lineup.map((e) => {
            if (!e.character || e.visual >= castShown || (INSPECT.solo && e.visual !== 0)) return null;
            return (
                // Remount when a character moves to another visual seat (contacts are baked per chair).
                <CharacterSlot key={`${e.character.id}@${e.visual}`} def={withQuaternius(e.character)} detailed={QUATERNIUS_ON || SHOW_MENU_CAST} />
            );
          })}
          {showCast && !INSPECT.studio && <Nameplates />}
          <CameraRig />
        </>
      )}
      <AdaptiveResolution range={preset.dpr} />
      <PerfProbe />
      {FPS_CAP > 0 && <FrameLimiter fps={FPS_CAP} />}
    </Canvas>
  );
}
