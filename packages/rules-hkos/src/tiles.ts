/**
 * HKOS_V1 tile model (docs/ruleset.md §1).
 *
 * Kinds 0–33 are playing tiles: characters 0–8, dots 9–17, bamboo 18–26,
 * winds 27–30 (E S W N), dragons 31–33 (red, green, white).
 * Kinds 34–41 are bonus tiles: flowers 1–4 (34–37) and seasons 1–4 (38–41).
 *
 * Physical tile ids 0–143: ids 0–135 are four copies of each playing kind
 * (kind = floor(id / 4)); ids 136–143 are the eight bonus tiles.
 */
export type TileId = number;
export type Kind = number;

export const TILE_COUNT = 144;
export const PLAYING_KINDS = 34;
export const WIND_BASE = 27;
export const DRAGON_BASE = 31;
export const FLOWER_BASE = 34;
export const SEASON_BASE = 38;

export type Suit = 'm' | 'p' | 's';
export const SUITS: readonly Suit[] = ['m', 'p', 's'];

export function kindOf(id: TileId): Kind {
  if (!Number.isInteger(id) || id < 0 || id >= TILE_COUNT) throw new RangeError(`invalid tile id ${id}`);
  return id < 136 ? Math.floor(id / 4) : FLOWER_BASE + (id - 136);
}

export const isSuited = (k: Kind) => k >= 0 && k < WIND_BASE;
export const isWind = (k: Kind) => k >= WIND_BASE && k < DRAGON_BASE;
export const isDragon = (k: Kind) => k >= DRAGON_BASE && k < PLAYING_KINDS;
export const isHonor = (k: Kind) => isWind(k) || isDragon(k);
export const isBonus = (k: Kind) => k >= FLOWER_BASE && k < FLOWER_BASE + 8;
export const isFlower = (k: Kind) => k >= FLOWER_BASE && k < SEASON_BASE;
export const isSeason = (k: Kind) => k >= SEASON_BASE && k < SEASON_BASE + 4;
export const suitOf = (k: Kind): Suit | null => (isSuited(k) ? SUITS[Math.floor(k / 9)]! : null);
/** 1–9 for suited kinds, 0 otherwise. */
export const rankOf = (k: Kind) => (isSuited(k) ? (k % 9) + 1 : 0);
export const isTerminal = (k: Kind) => isSuited(k) && (rankOf(k) === 1 || rankOf(k) === 9);
export const isTerminalOrHonor = (k: Kind) => isTerminal(k) || isHonor(k);
/** Wind index 0–3 (E S W N) for wind kinds. */
export const windIndex = (k: Kind) => k - WIND_BASE;
/** Bonus tile number 1–4 (matches seat wind index + 1, R-TILE-3). */
export const bonusNumber = (k: Kind) => (isFlower(k) ? k - FLOWER_BASE + 1 : isSeason(k) ? k - SEASON_BASE + 1 : 0);

export const THIRTEEN_ORPHAN_KINDS: readonly Kind[] = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];

export function allTileIds(): TileId[] {
  return Array.from({ length: TILE_COUNT }, (_, i) => i);
}

const WIND_NAMES = ['East', 'South', 'West', 'North'] as const;
const DRAGON_NAMES = ['Red Dragon', 'Green Dragon', 'White Dragon'] as const;
const SUIT_NAMES: Record<Suit, string> = { m: 'Characters', p: 'Dots', s: 'Bamboo' };
const FLOWER_NAMES = ['Plum', 'Orchid', 'Chrysanthemum', 'Bamboo'] as const;
const SEASON_NAMES = ['Spring', 'Summer', 'Autumn', 'Winter'] as const;
export const WIND_LABELS = WIND_NAMES;

export function kindName(k: Kind): string {
  if (isSuited(k)) return `${rankOf(k)} ${SUIT_NAMES[suitOf(k)!]}`;
  if (isWind(k)) return `${WIND_NAMES[windIndex(k)]} Wind`;
  if (isDragon(k)) return DRAGON_NAMES[k - DRAGON_BASE]!;
  if (isFlower(k)) return `Flower ${bonusNumber(k)} (${FLOWER_NAMES[k - FLOWER_BASE]})`;
  if (isSeason(k)) return `Season ${bonusNumber(k)} (${SEASON_NAMES[k - SEASON_BASE]})`;
  return `?${k}`;
}

/** Compact code: 1m…9s, E S W N, Rd Gd Wd, F1–F4, S1–S4. */
export function kindCode(k: Kind): string {
  if (isSuited(k)) return `${rankOf(k)}${suitOf(k)}`;
  if (isWind(k)) return 'ESWN'[windIndex(k)]!;
  if (isDragon(k)) return ['Rd', 'Gd', 'Wd'][k - DRAGON_BASE]!;
  if (isFlower(k)) return `F${bonusNumber(k)}`;
  if (isSeason(k)) return `S${bonusNumber(k)}`;
  return '?';
}

/**
 * Parses test notation into kinds: "123m 55p EEE RdRd F1".
 * Digits accumulate until a suit letter; honors are E S W N Rd Gd Wd; bonus F1–F4 / S1–S4.
 */
export function parseKinds(text: string): Kind[] {
  const out: Kind[] = [];
  let digits: number[] = [];
  const s = text.replace(/\s+/g, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i]!;
    if (c >= '1' && c <= '9') {
      digits.push(Number(c));
      continue;
    }
    if (c === 'm' || c === 'p' || c === 's') {
      if (!digits.length) throw new Error(`suit without ranks at ${i} in "${text}"`);
      const base = { m: 0, p: 9, s: 18 }[c];
      for (const d of digits) out.push(base + d - 1);
      digits = [];
      continue;
    }
    if (digits.length) throw new Error(`ranks without suit at ${i} in "${text}"`);
    const two = s.slice(i, i + 2);
    if (two === 'Rd' || two === 'Gd' || two === 'Wd') {
      out.push(DRAGON_BASE + ['Rd', 'Gd', 'Wd'].indexOf(two));
      i++;
      continue;
    }
    if ((c === 'F' || c === 'S') && /[1-4]/.test(s[i + 1] ?? '')) {
      out.push((c === 'F' ? FLOWER_BASE : SEASON_BASE) + Number(s[i + 1]) - 1);
      i++;
      continue;
    }
    const w = 'ESWN'.indexOf(c);
    if (w >= 0) {
      out.push(WIND_BASE + w);
      continue;
    }
    throw new Error(`unexpected "${c}" in "${text}"`);
  }
  if (digits.length) throw new Error(`trailing ranks in "${text}"`);
  return out;
}

export function countsOf(kinds: readonly Kind[]): number[] {
  const c = new Array<number>(PLAYING_KINDS).fill(0);
  for (const k of kinds) {
    if (k < 0 || k >= PLAYING_KINDS) throw new RangeError(`not a playing kind ${k}`);
    c[k]!++;
  }
  return c;
}

export function sortKinds(kinds: readonly Kind[]): Kind[] {
  return kinds.slice().sort((a, b) => a - b);
}
