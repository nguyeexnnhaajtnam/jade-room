import { useEffect } from 'react';
import { gameEvents } from '../stores/events';
import { useSettingsStore } from '../stores/settingsStore';
import { audio } from './audioManager';

/** Wires game events + settings to the audio manager. */
export function useAudioBindings(): void {
  const muted = useSettingsStore((s) => s.muted);
  const volume = useSettingsStore((s) => s.volume);

  useEffect(() => audio.setMuted(muted), [muted]);
  useEffect(() => audio.setMasterVolume(volume), [volume]);

  useEffect(() => {
    const start = () => audio.startAmbient();
    window.addEventListener('pointerdown', start, { once: true });
    window.addEventListener('keydown', start, { once: true });
    const onVis = () => audio.setHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    const off = gameEvents.on((e) => {
      switch (e.type) {
        case 'tileDiscarded':
          window.setTimeout(() => audio.play('clack', { volume: e.seat === 0 ? 1 : 0.7 }), 380);
          break;
        case 'tileDrawn':
          audio.play('draw', { volume: e.seat === 0 ? 1 : 0.6 });
          break;
        case 'meld':
          audio.play('clack', { volume: e.seat === 0 ? 0.9 : 0.6, rate: 0.9 });
          window.setTimeout(() => audio.play('clack', { volume: 0.5, rate: 1.05 }), 120);
          break;
        case 'handResult':
          audio.play('ui', { rate: e.won ? 1.2 : 0.8 });
          break;
        case 'tileSelected':
          audio.play('select');
          break;
        case 'uiClick':
          audio.play('ui');
          break;
        default:
          break;
      }
    });
    return () => {
      off();
      window.removeEventListener('pointerdown', start);
      window.removeEventListener('keydown', start);
      document.removeEventListener('visibilitychange', onVis);
      audio.dispose();
    };
  }, []);
}
