/**
 * Screen orchestration over the always-on 3D scene: main menu → lobby → match HUD.
 * Panels are kept to the edges so the table stays the primary view.
 */
import { useEffect } from 'react';
import { discardSelected } from '../interaction/actions';
import { useNetStore } from '../net/netStore';
import { PerfOverlay } from '../performance/PerfOverlay';
import { useInteractionStore } from '../stores/interactionStore';
import { useSettingsStore } from '../stores/settingsStore';
import { ConnectionOverlay, RulesReference, Toasts, TopBar } from './common';
import { CreditsScreen } from './CreditsScreen';
import { GameHud } from './GameHud';
import { Lobby } from './Lobby';
import { Menu } from './Menu';
import { useUiStore } from './uiStore';

export function Hud() {
  const showPerf = useSettingsStore((s) => s.showPerf);
  const filmGrain = useSettingsStore((s) => s.quality !== 'low');
  const room = useNetStore((s) => s.room);
  const inMatch = useNetStore((s) => s.update !== null && s.room?.matchId === s.update.matchId);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === ' ' || e.key === 'Enter') {
        if (discardSelected()) e.preventDefault();
      } else if (e.key === 'Escape') {
        useInteractionStore.getState().clearSelection();
        useUiStore.getState().setRulesOpen(false);
        useUiStore.getState().setCreditsOpen(false);
      } else if (e.key === 'F2') {
        e.preventDefault();
        useSettingsStore.getState().togglePerf();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="hud">
      {filmGrain && <div className="grain" aria-hidden />}
      <div className="vignette" aria-hidden />
      <TopBar />
      {!room && <Menu />}
      {room && room.status === 'lobby' && <Lobby />}
      {room && inMatch && <GameHud />}
      {room && inMatch && <div className="hint">Click a tile to select · click again or Discard · drag to look · scroll to zoom · T tactical · R reset</div>}
      <ConnectionOverlay />
      <RulesReference />
      <CreditsScreen />
      <Toasts />
      {showPerf && <PerfOverlay />}
    </div>
  );
}
