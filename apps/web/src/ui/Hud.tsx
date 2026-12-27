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
      if (e.key === ' ' || e.key === 'Enter') {
        const target = e.target;
        if (e.defaultPrevented || e.repeat || (target instanceof HTMLElement && (
          target.isContentEditable || target.closest('button, input, select, textarea, a, summary, [role="button"], [role="dialog"]')
        ))) return;
        const { rulesOpen, creditsOpen } = useUiStore.getState();
        if (rulesOpen || creditsOpen) return;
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
    <div className={`hud${inMatch ? ' in-match' : ''}`}>
      {filmGrain && <div className="grain" aria-hidden />}
      <div className="vignette" aria-hidden />
      <TopBar />
      {!room && <Menu />}
      {room && room.status === 'lobby' && <Lobby />}
      {room && inMatch && <GameHud />}
      {room && inMatch && <div className="hint">Bấm quân để chọn · bấm lại để đánh · kéo để nhìn · cuộn để zoom · V góc thứ nhất · T toàn bàn</div>}
      <ConnectionOverlay />
      <RulesReference />
      <CreditsScreen />
      <Toasts />
      {showPerf && <PerfOverlay />}
    </div>
  );
}
