/**
 * The 3D canvas. Lazy-loaded by App so the HUD/loading screen appear before
 * the Three.js bundle is parsed.
 */
import { Canvas, useThree } from '@react-three/fiber';
import { useEffect, useState } from 'react';
import * as THREE from 'three';
import { CameraRig } from '../camera/CameraRig';
import { CharacterSlot } from '../characters/CharacterSlot';
import { Lighting } from '../environment/Lighting';
import { Room } from '../environment/Room';
import { INSPECT } from '../inspect/inspectParams';
import { InspectStage } from '../inspect/InspectStage';
import { PlayerHand } from '../interaction/PlayerHand';
import { MahjongTable } from '../mahjong/MahjongTable';
import { DiscardTiles, ExposedTiles, OpponentHands, WallTiles } from '../mahjong/TableTiles';
import { useLineup } from '../net/lineup';
import { TileResourcesProvider } from '../mahjong/TileResourcesContext';
import { TurnMarker } from '../mahjong/TurnMarker';
import { AdaptiveResolution } from '../performance/AdaptiveResolution';
import { PerfProbe } from '../performance/PerfProbe';
import { QUALITY_PRESETS, useSettingsStore } from '../stores/settingsStore';
import { Nameplates } from '../ui/Nameplates';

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

function FrameLimiter({ fps }: { fps: number }) {
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    const t = window.setInterval(() => invalidate(), 1000 / fps);
    return () => window.clearInterval(t);
  }, [fps, invalidate]);
  return null;
}

export default function GameScene() {
  const quality = useSettingsStore((s) => s.quality);
  const preset = QUALITY_PRESETS[quality];
  const hidden = usePageHidden();
  const lineup = useLineup();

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
        gl.toneMapping = THREE.ACESFilmicToneMapping;
        gl.toneMappingExposure = 1.05;
      }}
    >
      <color attach="background" args={['#060708']} />
      <fog attach="fog" args={['#0b0908', 6, 18]} />
      <Lighting preset={preset} />
      <Room animate={preset.animatedWindow} chairs={!INSPECT.standing} />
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
          {lineup.map(
            (e) =>
              e.character && (
                // Remount when a character moves to another visual seat (contacts are baked per chair).
                <CharacterSlot key={`${e.character.id}@${e.visual}`} def={e.character} />
              ),
          )}
          <Nameplates />
          <CameraRig />
        </>
      )}
      <AdaptiveResolution range={preset.dpr} />
      <PerfProbe />
      {FPS_CAP > 0 && <FrameLimiter fps={FPS_CAP} />}
    </Canvas>
  );
}
