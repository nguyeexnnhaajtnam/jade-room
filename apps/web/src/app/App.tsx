import { Suspense, lazy, useEffect, useState } from 'react';
import { useAudioBindings } from '../audio/useAudioBindings';
import { useNetStore } from '../net/netStore';
import { INSPECT } from '../inspect/inspectParams';
import { DesktopOnly, useTooSmall } from '../ui/DesktopOnly';
import { Hud } from '../ui/Hud';
import { nameplateLayer } from '../ui/overlayLayer';

const GameScene = lazy(() => import('../scene/GameScene'));

function Loading() {
  return (
    <div className="loading">
      <div className="zh">翡翠廳</div>
      <div>Đang dọn bàn…</div>
    </div>
  );
}

export function App() {
  const tooSmall = useTooSmall();
  // Phones never load the 3D scene; a match already running survives a window resize.
  const [started, setStarted] = useState(!tooSmall);
  if (!started && !tooSmall) setStarted(true);
  return (
    <>
      {started && <Game />}
      {tooSmall && <DesktopOnly />}
    </>
  );
}

function Game() {
  useAudioBindings();
  useEffect(() => useNetStore.getState().connect(), []);
  return (
    <main className="app">
      <div
        className="nameplate-layer"
        ref={(el) => {
          if (el) nameplateLayer.current = el;
        }}
      />
      <Suspense fallback={<Loading />}>
        <GameScene />
      </Suspense>
      {!INSPECT.clean && <Hud />}
    </main>
  );
}
