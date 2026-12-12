/** R-SEAT-2 / R-WALL-1: production randomness comes from the platform CSPRNG, without modulo bias. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { secureRng, seededRng, shuffled } from '../src/rng';

afterEach(() => vi.restoreAllMocks());

describe('randomness (R-SEAT-2, R-WALL-1)', () => {
  it('secureRng draws from crypto.getRandomValues', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    secureRng().int(4);
    expect(spy).toHaveBeenCalled();
  });

  it('secureRng rejects out-of-range draws instead of reducing them modulo n', () => {
    // 2^32 - 1 lies above the largest multiple of 3 below 2^32, so it must be resampled.
    const values = [0xffffffff, 7];
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(((buf: Uint32Array) => {
      buf[0] = values.shift()!;
      return buf;
    }) as never);
    expect(secureRng().int(3)).toBe(7 % 3);
    expect(values).toHaveLength(0);
  });

  it('secureRng is roughly uniform over seats and rejects invalid ranges', () => {
    const rng = secureRng();
    const counts = [0, 0, 0, 0];
    const n = 40000;
    for (let i = 0; i < n; i++) counts[rng.int(4)]!++;
    const chi2 = counts.reduce((acc, c) => acc + (c - n / 4) ** 2 / (n / 4), 0);
    expect(chi2).toBeLessThan(25); // df = 3; p ≈ 1.6e-5 of a false failure
    expect(() => rng.int(0)).toThrow(RangeError);
    expect(() => rng.int(1.5)).toThrow(RangeError);
  });

  it('shuffled returns a permutation and is deterministic for a seeded rng', () => {
    const ids = Array.from({ length: 144 }, (_, i) => i);
    const a = shuffled(ids, seededRng(7));
    expect([...a].sort((x, y) => x - y)).toEqual(ids);
    expect(shuffled(ids, seededRng(7))).toEqual(a);
    expect(shuffled(ids, secureRng())).toHaveLength(144);
  });
});
