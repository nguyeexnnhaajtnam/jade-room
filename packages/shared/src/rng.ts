/**
 * Randomness sources. Production shuffles use a CSPRNG (`secureRng`); tests use a
 * seeded deterministic generator (`seededRng`). Both expose the same interface.
 */
export interface Rng {
  /** Uniform integer in [0, n). */
  int(n: number): number;
}

/** Deterministic mulberry32 generator, for tests and replays only. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { int: (n) => Math.floor(next() * n) };
}

/** Cryptographically secure generator using Web Crypto (Node 20+ and browsers). */
export function secureRng(): Rng {
  const buf = new Uint32Array(1);
  return {
    int(n) {
      if (!Number.isInteger(n) || n <= 0 || n > 2 ** 32) throw new RangeError(`bad range ${n}`);
      // Rejection sampling removes modulo bias.
      const limit = Math.floor(2 ** 32 / n) * n;
      for (;;) {
        globalThis.crypto.getRandomValues(buf);
        const v = buf[0]!;
        if (v < limit) return v % n;
      }
    },
  };
}

/** Fisher–Yates shuffle (returns a new array). */
export function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = items.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
