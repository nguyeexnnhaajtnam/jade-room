/** Structural hand analysis (docs/ruleset.md §7). Scoring is separate (scoring.ts). */
import { PLAYING_KINDS, THIRTEEN_ORPHAN_KINDS, countsOf, isSuited, rankOf, type Kind } from './tiles';

export type SetType = 'chow' | 'pong' | 'kong';

/** A declared meld. `kind` is the lowest kind (chow) or the repeated kind (pong/kong). */
export interface Meld {
  readonly type: SetType;
  readonly kind: Kind;
  /** True only for a concealed kong (R-MELD-KONG-CONCEALED). */
  readonly concealed: boolean;
}

export interface Group {
  readonly type: SetType | 'pair';
  readonly kind: Kind;
  /** Concealed for scoring: concealed kongs and hand sets not completed by a claimed tile. */
  readonly concealed: boolean;
  /** True for declared melds. */
  readonly declared: boolean;
}

export interface Decomposition {
  readonly pair: Kind;
  readonly sets: readonly { type: 'chow' | 'pong'; kind: Kind }[];
}

/** All ways to split `counts` (playing kinds only) into one pair and `setsNeeded` sets. */
export function standardDecompositions(counts: readonly number[], setsNeeded: number): Decomposition[] {
  const total = counts.reduce((a, b) => a + b, 0);
  if (total !== setsNeeded * 3 + 2) return [];
  const out: Decomposition[] = [];
  const c = counts.slice();
  const acc: { type: 'chow' | 'pong'; kind: Kind }[] = [];
  const recurse = (need: number, pair: Kind) => {
    if (need === 0) {
      if (c.every((x) => x === 0)) out.push({ pair, sets: acc.slice() });
      return;
    }
    let i = 0;
    while (i < PLAYING_KINDS && c[i] === 0) i++;
    if (i >= PLAYING_KINDS) return;
    if (c[i]! >= 3) {
      c[i]! -= 3;
      acc.push({ type: 'pong', kind: i });
      recurse(need - 1, pair);
      acc.pop();
      c[i]! += 3;
    }
    if (isSuited(i) && rankOf(i) <= 7 && c[i + 1]! > 0 && c[i + 2]! > 0) {
      c[i]!--;
      c[i + 1]!--;
      c[i + 2]!--;
      acc.push({ type: 'chow', kind: i });
      recurse(need - 1, pair);
      acc.pop();
      c[i]!++;
      c[i + 1]!++;
      c[i + 2]!++;
    }
  };
  for (let p = 0; p < PLAYING_KINDS; p++) {
    if (c[p]! < 2) continue;
    c[p]! -= 2;
    recurse(setsNeeded, p);
    c[p]! += 2;
  }
  return out;
}

/** R-WIN-2: seven pairs of different kinds, fully concealed. */
export function isSevenPairs(concealed: readonly Kind[], melds: readonly Meld[]): boolean {
  if (melds.length || concealed.length !== 14) return false;
  const c = countsOf(concealed);
  return c.filter((x) => x === 2).length === 7;
}

/** R-WIN-3: thirteen orphans, fully concealed. */
export function isThirteenOrphans(concealed: readonly Kind[], melds: readonly Meld[]): boolean {
  if (melds.length || concealed.length !== 14) return false;
  const c = countsOf(concealed);
  let pairs = 0;
  for (let k = 0; k < PLAYING_KINDS; k++) {
    const orphan = THIRTEEN_ORPHAN_KINDS.includes(k);
    if (!orphan && c[k]! > 0) return false;
    if (orphan && c[k] === 0) return false;
    if (c[k] === 2) pairs++;
    if (c[k]! > 2) return false;
  }
  return pairs === 1;
}

/** Expected concealed tile count for a complete hand with the given melds. */
export const completeConcealedCount = (melds: readonly Meld[]) => 14 - 3 * melds.length;

/** True when the tiles form any valid winning structure (ignores faan). */
export function isWinningStructure(concealed: readonly Kind[], melds: readonly Meld[]): boolean {
  if (concealed.length !== completeConcealedCount(melds)) return false;
  if (isSevenPairs(concealed, melds) || isThirteenOrphans(concealed, melds)) return true;
  return standardDecompositions(countsOf(concealed), 4 - melds.length).length > 0;
}

/** Meld tile kinds (kongs contribute four). */
export function meldKinds(m: Meld): Kind[] {
  if (m.type === 'chow') return [m.kind, m.kind + 1, m.kind + 2];
  return new Array<Kind>(m.type === 'kong' ? 4 : 3).fill(m.kind);
}
