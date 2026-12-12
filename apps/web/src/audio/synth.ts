/**
 * PLACEHOLDER SOUND DESIGN: all sounds are synthesised procedurally into
 * 16-bit PCM WAV data so the prototype ships without third-party audio.
 * Replace with recorded/licensed samples via `SOUND_SOURCES` in audioManager.ts.
 */
import { createRng } from '../util/rng';

export const SAMPLE_RATE = 22050;

export type SoundId = 'clack' | 'draw' | 'select' | 'ui' | 'rain' | 'room';

function envelope(t: number, attack: number, decay: number): number {
  return t < attack ? t / attack : Math.exp(-(t - attack) / decay);
}

/** One-pole low-pass filter in place. */
function lowpass(x: Float32Array, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const a = 1 / SAMPLE_RATE / (rc + 1 / SAMPLE_RATE);
  let y = 0;
  for (let i = 0; i < x.length; i++) {
    y += a * (x[i]! - y);
    x[i] = y;
  }
  return x;
}

function highpass(x: Float32Array, cutoffHz: number): Float32Array {
  const rc = 1 / (2 * Math.PI * cutoffHz);
  const a = rc / (rc + 1 / SAMPLE_RATE);
  let prevX = 0;
  let prevY = 0;
  for (let i = 0; i < x.length; i++) {
    const xi = x[i]!;
    const yi = a * (prevY + xi - prevX);
    prevX = xi;
    prevY = yi;
    x[i] = yi;
  }
  return x;
}

function normalize(x: Float32Array, peak: number): Float32Array {
  let m = 0;
  for (const v of x) m = Math.max(m, Math.abs(v));
  if (m > 0) for (let i = 0; i < x.length; i++) x[i] = (x[i]! / m) * peak;
  return x;
}

export function synthesize(id: SoundId, seed = 1): Float32Array {
  const rng = createRng(seed);
  const noise = () => rng() * 2 - 1;
  switch (id) {
    case 'clack': {
      // Hard tile hitting felt-covered wood: bright click + hollow knock.
      const n = Math.floor(SAMPLE_RATE * 0.16);
      const out = new Float32Array(n);
      const click = highpass(Float32Array.from({ length: n }, noise), 1800);
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        const knock = Math.sin(2 * Math.PI * 820 * t) * 0.6 + Math.sin(2 * Math.PI * 1340 * t) * 0.35 + Math.sin(2 * Math.PI * 210 * t) * 0.5;
        out[i] = click[i]! * envelope(t, 0.0005, 0.006) * 1.2 + knock * envelope(t, 0.001, 0.025);
      }
      return normalize(out, 0.85);
    }
    case 'draw': {
      const n = Math.floor(SAMPLE_RATE * 0.22);
      const out = lowpass(Float32Array.from({ length: n }, noise), 2400);
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        out[i] = out[i]! * Math.sin(Math.PI * Math.min(1, t / 0.22)) + (t > 0.17 ? Math.sin(2 * Math.PI * 900 * t) * envelope(t - 0.17, 0.001, 0.01) * 0.4 : 0);
      }
      return normalize(out, 0.5);
    }
    case 'select': {
      const n = Math.floor(SAMPLE_RATE * 0.07);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        out[i] = (Math.sin(2 * Math.PI * 1600 * t) * 0.5 + noise() * 0.3) * envelope(t, 0.0005, 0.008);
      }
      return normalize(out, 0.4);
    }
    case 'ui': {
      const n = Math.floor(SAMPLE_RATE * 0.05);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const t = i / SAMPLE_RATE;
        out[i] = Math.sin(2 * Math.PI * 660 * t) * envelope(t, 0.001, 0.012);
      }
      return normalize(out, 0.3);
    }
    case 'rain': {
      // Seamless 6 s loop: filtered noise bed + scattered droplets, crossfaded at the seam.
      const len = Math.floor(SAMPLE_RATE * 6);
      const fade = Math.floor(SAMPLE_RATE * 0.5);
      const raw = Float32Array.from({ length: len + fade }, noise);
      lowpass(raw, 1400);
      highpass(raw, 180);
      for (let d = 0; d < 260; d++) {
        const at = Math.floor(rng() * (len + fade - 800));
        const amp = 0.4 + rng() * 1.4;
        const f = 1800 + rng() * 2600;
        for (let i = 0; i < 700; i++) {
          const t = i / SAMPLE_RATE;
          raw[at + i] = raw[at + i]! + Math.sin(2 * Math.PI * f * t) * amp * envelope(t, 0.0004, 0.004) * 0.25;
        }
      }
      const out = new Float32Array(len);
      for (let i = 0; i < len; i++) out[i] = raw[i]!;
      for (let i = 0; i < fade; i++) {
        const k = i / fade;
        out[i] = raw[i]! * k + raw[len + i]! * (1 - k);
      }
      return normalize(out, 0.55);
    }
    case 'room': {
      // Ceiling-fan / fridge hum, periodic for seamless looping (2 s).
      const len = SAMPLE_RATE * 2;
      const out = new Float32Array(len);
      for (let i = 0; i < len; i++) {
        const t = i / SAMPLE_RATE;
        out[i] = Math.sin(2 * Math.PI * 50 * t) * 0.5 + Math.sin(2 * Math.PI * 100 * t) * 0.25 + Math.sin(2 * Math.PI * 150 * t) * 0.08 + Math.sin(2 * Math.PI * 1.5 * t) * 0.05;
      }
      return normalize(out, 0.25);
    }
  }
}

/** Encodes mono float samples as a 16-bit PCM WAV file. */
export function encodeWav(samples: Float32Array, sampleRate = SAMPLE_RATE): Uint8Array {
  const dataBytes = samples.length * 2;
  const buf = new ArrayBuffer(44 + dataBytes);
  const v = new DataView(buf);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!));
    v.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return new Uint8Array(buf);
}

export function toDataUri(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return `data:audio/wav;base64,${btoa(bin)}`;
}
