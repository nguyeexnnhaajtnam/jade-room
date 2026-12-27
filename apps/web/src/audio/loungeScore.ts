import { encodeWav } from './synth';

const RATE = 11025;
const BEAT = 60 / 82;
const BARS = [
  { bass: 45, voicing: [55, 59, 60, 64], melody: [76, 74, 72, 67] },
  { bass: 43, voicing: [55, 57, 60, 64], melody: [69, 72, 74] },
  { bass: 41, voicing: [52, 55, 57, 60], melody: [76, 72, 69, 67] },
  { bass: 40, voicing: [54, 56, 59, 62], melody: [68, 71, 74] },
  { bass: 45, voicing: [55, 59, 60, 64], melody: [79, 76, 74, 72] },
  { bass: 48, voicing: [53, 57, 60, 64], melody: [69, 72, 76] },
  { bass: 47, voicing: [53, 57, 60, 62], melody: [77, 74, 72, 71] },
  { bass: 40, voicing: [52, 56, 62, 65], melody: [74, 71, 68] },
] as const;

/** Original eight-bar lounge cue for the parlour. Render only once, on demand. */
export function renderLoungeScore(): Uint8Array {
  const pcm = new Float32Array(Math.round(BARS.length * 4 * BEAT * RATE));
  function note(midi: number, beat: number, beats: number, volume: number, brightness: number) {
    const start = Math.round(beat * BEAT * RATE);
    const length = Math.round(beats * BEAT * RATE);
    const step = 2 * Math.PI * 440 * 2 ** ((midi - 69) / 12) / RATE;
    for (let i = 0; i < length; i++) {
      const age = i / RATE;
      const envelope = Math.min(1, age / 0.022, (length - i) / (RATE * 0.09)) * Math.exp(-age * 1.6);
      const phase = step * i;
      const sample = Math.sin(phase) + brightness * (0.3 * Math.sin(2 * phase) + 0.12 * Math.sin(3 * phase));
      // Wrap the tails through the seam instead of cutting them off at the last bar.
      const index = (start + i) % pcm.length;
      pcm[index] = pcm[index]! + volume * envelope * sample;
    }
  }

  BARS.forEach(({ bass, voicing, melody }, index) => {
    const start = index * 4;
    note(bass, start, 1.2, 0.2, 0.12);
    note(bass + 7, start + 2.25, 0.95, 0.13, 0.18);
    voicing.forEach((midi, i) => {
      note(midi, start + 0.42 + i * 0.045, 2.4, 0.078, 0.47);
      note(midi, start + 2.65 + i * 0.055, 1.25, 0.051, 0.4);
    });
    const phrasing = melody.length === 4 ? [0.7, 1.46, 2.2, 3.05] : [0.63, 1.85, 3.1];
    melody.forEach((midi, i) => {
      const onset = start + phrasing[i]!;
      note(midi, onset, 0.76, 0.18, 0.82);
      note(midi, onset + 0.29, 0.7, 0.027, 0.5);
    });
  });
  return encodeWav(pcm, RATE);
}
