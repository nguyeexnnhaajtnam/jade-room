import { Suspense, lazy, useEffect } from 'react';
import { useAudioBindings } from '../audio/useAudioBindings';
import { useNetStore } from '../net/netStore';
import { INSPECT } from '../inspect/inspectParams';
import { Hud } from '../ui/Hud';
import { nameplateLayer } from '../ui/overlayLayer';

const GameScene = lazy(() => import('../scene/GameScene'));

function Loading() {
  return (
    <div className="loading">
      <div className="zh">翡翠廳</div>
      <div>Setting the table…</div>
    </div>
  );
}

export function App() {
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
