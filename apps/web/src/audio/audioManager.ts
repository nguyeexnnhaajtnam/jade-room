/**
 * Howler-based audio. Sounds are lazily synthesised on first use (after a user
 * gesture, which also satisfies browser autoplay policies).
 */
import { Howl, Howler } from 'howler';
import { encodeWav, synthesize, toDataUri, type SoundId } from './synth';
import { renderLoungeScore } from './loungeScore';

/** Override any entry with a URL to a recorded asset to replace the synthesised placeholder. */
export const SOUND_SOURCES: Partial<Record<SoundId, string>> = {};

const VOLUMES: Record<SoundId, number> = { clack: 0.8, draw: 0.45, select: 0.35, ui: 0.3, rain: 0.05, room: 0.12 };
const musicTracks = Object.entries(import.meta.glob('./music/*.{mp3,wav}', { eager: true, query: '?url', import: 'default' }))
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url as string);

class AudioManager {
  private readonly howls = new Map<SoundId, Howl>();
  private ambientStarted = false;
  private hiddenMute = false;
  private userMuted = false;
  private music: Howl | null = null;
  private musicIndex = 0;
  private proceduralUrl: string | null = null;

  private playMusic(): void {
    const file = musicTracks[this.musicIndex];
    if (!file && !this.proceduralUrl) {
      const score = new Uint8Array(renderLoungeScore());
      this.proceduralUrl = URL.createObjectURL(new Blob([score], { type: 'audio/wav' }));
    }
    const track = new Howl({
      src: [file ?? this.proceduralUrl!],
      format: file ? undefined : ['wav'],
      html5: !!file,
      loop: !file,
      volume: file ? 0.14 : 0.1,
      onend: file ? () => {
        if (this.music !== track) return;
        track.unload();
        this.music = null;
        this.musicIndex = (this.musicIndex + 1) % musicTracks.length;
        this.playMusic();
      } : undefined,
    });
    this.music = track;
    if (!this.userMuted && !this.hiddenMute) track.play();
  }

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
    if (!this.userMuted && !this.hiddenMute) this.playMusic();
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
    if (this.userMuted || this.hiddenMute) this.music?.pause();
    else if (this.music && !this.music.playing()) this.music.play();
    else if (this.ambientStarted && !this.music) this.playMusic();
  }

  dispose(): void {
    this.music?.unload();
    this.music = null;
    this.musicIndex = 0;
    if (this.proceduralUrl) URL.revokeObjectURL(this.proceduralUrl);
    this.proceduralUrl = null;
    for (const h of this.howls.values()) h.unload();
    this.howls.clear();
    this.ambientStarted = false;
  }
}

export const audio = new AudioManager();
