/**
 * Opt-in automation/debug hooks, enabled only with `?debug` in the URL.
 * Used by headless screenshot / interaction smoke tests.
 */
import { useGameStore } from '../stores/gameStore';
import { useInteractionStore } from '../stores/interactionStore';
import { useSettingsStore } from '../stores/settingsStore';
import { gameEvents } from '../stores/events';
import { useNetStore } from '../net/netStore';
import { usePerfStore } from '../performance/perfStore';
import { animCost } from '../animation/animCost';
import { allRigs } from '../characters/rigRegistry';

export interface JadeDebug {
  game: typeof useGameStore;
  net: typeof useNetStore;
  interaction: typeof useInteractionStore;
  settings: typeof useSettingsStore;
  events: typeof gameEvents;
  perf: typeof usePerfStore;
  /** Cumulative character animation update time (ms) and update calls. */
  anim: typeof animCost;
  /** Screen-space centres of the player's hand tiles, filled by PlayerHand. */
  handScreen: { id: number; x: number; y: number }[];
  /** Animation state per visual seat (for E2E diagnostics). */
  animation(): { seat: number; id: string; clip: string; placeholder: boolean }[];
}

export const debugEnabled = typeof location !== 'undefined' && new URLSearchParams(location.search).has('debug');

export function installDebugHooks(): void {
  if (!debugEnabled) return;
  (window as unknown as { __jade: JadeDebug }).__jade = {
    game: useGameStore,
    net: useNetStore,
    interaction: useInteractionStore,
    settings: useSettingsStore,
    events: gameEvents,
    perf: usePerfStore,
    anim: animCost,
    handScreen: [],
    animation: () => [...allRigs()].map(([seat, r]) => ({ seat, id: r.id, clip: r.animator.current, placeholder: r.placeholder })),
  };
}

export function debugHandle(): JadeDebug | undefined {
  return debugEnabled ? (window as unknown as { __jade?: JadeDebug }).__jade : undefined;
}
