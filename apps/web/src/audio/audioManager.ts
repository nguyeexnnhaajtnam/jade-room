/**
 * Howler-based audio. Sounds are lazily synthesised on first use (after a user
 * gesture, which also satisfies browser autoplay policies).
 */
import { Howl, Howler } from 'howler';
import { encodeWav, synthesize, toDataUri, type SoundId } from './synth';

/** Override any entry with a URL to a recorded asset to replace the synthesised placeholder. */
export const SOUND_SOURCES: Partial<Record<SoundId, string>> = {};

const VOLUMES: Record<SoundId, number> = { clack: 0.8, draw: 0.45, select: 0.35, ui: 0.3, rain: 0.32, room: 0.12 };

class AudioManager {
  private readonly howls = new Map<SoundId, Howl>();
  private ambientStarted = false;
  private hiddenMute = false;
  private userMuted = false;

  private get(id: SoundId): Howl {
    let h = this.howls.get(id);
    if (!h) {
      const src = SOUND_SOURCES[id] ?? toDataUri(encodeWav(synthesize(id, id.length * 7919)));
      const loop = id === 'rain' || id === 'room';
      h = new Howl({ src: [src], format: ['wav'], volume: VOLUMES[id], loop, html5: false });
      this.howls.set(id, h);
    }
    return h;
  }

  play(id: SoundId, opts: { rate?: number; volume?: number } = {}): void {
    if (this.userMuted) return;
    const h = this.get(id);
    const sid = h.play();
    h.rate(opts.rate ?? 0.94 + Math.random() * 0.12, sid);
    if (opts.volume !== undefined) h.volume(VOLUMES[id] * opts.volume, sid);
  }

  startAmbient(): void {
    if (this.ambientStarted) return;
    this.ambientStarted = true;
    const rain = this.get('rain');
    rain.play();
    rain.fade(0, VOLUMES.rain, 2500);
    this.get('room').play();
  }

  setMasterVolume(v: number): void {
    Howler.volume(v);
  }

  setMuted(m: boolean): void {
    this.userMuted = m;
    this.apply();
  }

  setHidden(hidden: boolean): void {
    this.hiddenMute = hidden;
    this.apply();
  }

  private apply(): void {
    Howler.mute(this.userMuted || this.hiddenMute);
  }

  dispose(): void {
    for (const h of this.howls.values()) h.unload();
    this.howls.clear();
    this.ambientStarted = false;
  }
}

export const audio = new AudioManager();
