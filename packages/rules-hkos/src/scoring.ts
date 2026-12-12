/**
 * Faan evaluation (docs/ruleset.md §7–§8). Pure: no game state, no randomness.
 * Every valid decomposition (and every placement of a claimed winning tile) is
 * scored; the best one is returned (R-WIN-5).
 */
import type { RulesetConfig } from './config';
import {
  completeConcealedCount,
  isSevenPairs,
  isThirteenOrphans,
  meldKinds,
  standardDecompositions,
  type Group,
  type Meld,
} from './decompose';
import { PATTERNS, type PatternId } from './patterns';
import {
  bonusNumber,
  countsOf,
  isDragon,
  isFlower,
  isHonor,
  isSeason,
  isSuited,
  isTerminal,
  isTerminalOrHonor,
  isWind,
  rankOf,
  suitOf,
  windIndex,
  type Kind,
} from './tiles';

export type WinMethod = 'discard' | 'selfDraw' | 'robKong';

export interface WinContext {
  /** Concealed tiles including the winning tile. */
  readonly concealed: readonly Kind[];
  readonly melds: readonly Meld[];
  readonly winningKind: Kind;
  readonly method: WinMethod;
  /** 0–3 = E S W N. */
  readonly seatWind: number;
  readonly prevailingWind: number;
  /** Exposed bonus tiles (flowers/seasons). */
  readonly bonus: readonly Kind[];
  /** Self-drawn on the last normal draw (W-LAST-TILE). */
  readonly lastTile?: boolean;
  /** Number of consecutive kongs this turn before the replacement draw that won (0 = none). */
  readonly kongChain?: number;
  readonly heavenly?: boolean;
  readonly earthly?: boolean;
}

export interface PatternHit {
  readonly id: PatternId;
  readonly name: string;
  readonly chinese: string;
  readonly faan: number;
  readonly category: (typeof PATTERNS)[PatternId]['category'];
  /** Instances (e.g. two dragon pongs). faan is already multiplied. */
  readonly count: number;
}

export interface Exclusion {
  readonly id: PatternId;
  readonly by: PatternId;
  readonly reason: string;
}

export interface ScoreResult {
  readonly structure: 'standard' | 'sevenPairs' | 'thirteenOrphans';
  readonly groups: readonly Group[];
  readonly patterns: readonly PatternHit[];
  readonly exclusions: readonly Exclusion[];
  readonly limit: boolean;
  /** Faan counting toward the minimum (R-WIN-4). */
  readonly qualifyingFaan: number;
  /** Uncapped sum of all awarded faan. */
  readonly rawFaan: number;
  /** min(maxFaan, rawFaan). */
  readonly totalFaan: number;
  readonly capApplied: boolean;
  /** Meets the minimum faan requirement. */
  readonly qualifies: boolean;
}

const hit = (id: PatternId, count = 1): PatternHit => {
  const p = PATTERNS[id];
  return { id, name: p.name, chinese: p.chinese, faan: p.faan * count, category: p.category, count };
};

/** Every tile kind in the hand, including meld tiles. */
function allKinds(ctx: WinContext): Kind[] {
  return [...ctx.concealed, ...ctx.melds.flatMap(meldKinds)];
}

function winConditions(ctx: WinContext, allowConcealed: boolean, out: PatternHit[], ex: Exclusion[]) {
  const chain = ctx.kongChain ?? 0;
  if (ctx.method === 'selfDraw') {
    if (chain >= 2) {
      out.push(hit('W-DOUBLE-KONG'));
      ex.push({ id: 'W-KONG-REPLACEMENT', by: 'W-DOUBLE-KONG', reason: 'included' });
      ex.push({ id: 'W-SELF-DRAW', by: 'W-DOUBLE-KONG', reason: 'included' });
    } else if (chain === 1) {
      out.push(hit('W-KONG-REPLACEMENT'));
      ex.push({ id: 'W-SELF-DRAW', by: 'W-KONG-REPLACEMENT', reason: 'included' });
    } else {
      out.push(hit('W-SELF-DRAW'));
    }
    if (ctx.lastTile) out.push(hit('W-LAST-TILE'));
  }
  if (ctx.method === 'robKong') out.push(hit('W-ROB-KONG'));
  if (allowConcealed && ctx.melds.every((m) => m.concealed)) out.push(hit('W-CONCEALED'));
}

function bonusPatterns(ctx: WinContext, out: PatternHit[], ex: Exclusion[]) {
  if (ctx.bonus.length === 0) {
    out.push(hit('B-NO-BONUS'));
    return;
  }
  const own = ctx.seatWind + 1;
  const flowers = ctx.bonus.filter(isFlower);
  const seasons = ctx.bonus.filter(isSeason);
  const ownFlower = flowers.some((k) => bonusNumber(k) === own);
  const ownSeason = seasons.some((k) => bonusNumber(k) === own);
  if (flowers.length === 4) {
    out.push(hit('B-ALL-FLOWERS'));
    if (ownFlower) ex.push({ id: 'B-OWN-FLOWER', by: 'B-ALL-FLOWERS', reason: 'replaced' });
  } else if (ownFlower) out.push(hit('B-OWN-FLOWER'));
  if (seasons.length === 4) {
    out.push(hit('B-ALL-SEASONS'));
    if (ownSeason) ex.push({ id: 'B-OWN-SEASON', by: 'B-ALL-SEASONS', reason: 'replaced' });
  } else if (ownSeason) out.push(hit('B-OWN-SEASON'));
}

/** Suit / orphan / honor-only patterns shared by standard and seven-pairs hands. */
function suitPatterns(kinds: readonly Kind[], out: PatternHit[]): { allHonors: boolean; oneSuit: boolean } {
  const suits = new Set(kinds.filter(isSuited).map(suitOf));
  const honors = kinds.some(isHonor);
  if (suits.size === 0) return { allHonors: true, oneSuit: false };
  if (suits.size === 1) out.push(hit(honors ? 'P-MIXED-ONE-SUIT' : 'P-ALL-ONE-SUIT'));
  if (kinds.every(isTerminalOrHonor) && honors && kinds.some(isTerminal)) out.push(hit('P-MIXED-ORPHANS'));
  return { allHonors: false, oneSuit: suits.size === 1 };
}

function finish(
  structure: ScoreResult['structure'],
  groups: Group[],
  limits: PatternId[],
  hand: PatternHit[],
  win: PatternHit[],
  bonus: PatternHit[],
  exclusions: Exclusion[],
  config: RulesetConfig,
): ScoreResult {
  if (limits.length) {
    const sorted = limits.slice().sort((a, b) => PATTERNS[b].faan - PATTERNS[a].faan);
    const top = sorted[0]!;
    for (const other of sorted.slice(1)) exclusions.push({ id: other, by: top, reason: 'only the highest limit counts' });
    for (const p of [...hand, ...bonus]) exclusions.push({ id: p.id, by: top, reason: 'limit hands score no other hand, honor or bonus faan' });
    const patterns = [hit(top), ...win];
    const raw = patterns.reduce((a, p) => a + p.faan, 0);
    const total = Math.min(config.maxFaan, raw);
    return { structure, groups, patterns, exclusions, limit: true, qualifyingFaan: total, rawFaan: raw, totalFaan: total, capApplied: raw > total, qualifies: true };
  }
  const patterns = [...hand, ...win, ...bonus];
  const core = [...hand, ...win].reduce((a, p) => a + p.faan, 0);
  const raw = core + bonus.reduce((a, p) => a + p.faan, 0);
  const total = Math.min(config.maxFaan, raw);
  const qualifying = config.bonusCountsTowardMinimum ? raw : core;
  return {
    structure,
    groups,
    patterns,
    exclusions,
    limit: false,
    qualifyingFaan: qualifying,
    rawFaan: raw,
    totalFaan: total,
    capApplied: raw > total,
    qualifies: qualifying >= config.minFaan,
  };
}

function scoreStandard(ctx: WinContext, groups: Group[], config: RulesetConfig): ScoreResult {
  const kinds = allKinds(ctx);
  const sets = groups.filter((g) => g.type !== 'pair');
  const pair = groups.find((g) => g.type === 'pair')!;
  const trips = sets.filter((g) => g.type === 'pong' || g.type === 'kong');
  const chows = sets.filter((g) => g.type === 'chow');
  const hand: PatternHit[] = [];
  const win: PatternHit[] = [];
  const bonus: PatternHit[] = [];
  const ex: Exclusion[] = [];
  const limits: PatternId[] = [];

  const windTrips = trips.filter((g) => isWind(g.kind));
  const dragonTrips = trips.filter((g) => isDragon(g.kind));
  if (windTrips.length === 4) limits.push('L-GREAT-WINDS');
  if (sets.filter((g) => g.type === 'kong').length === 4) limits.push('L-ALL-KONGS');
  if (kinds.every(isHonor)) limits.push('L-ALL-HONORS');
  if (trips.length === 4 && trips.every((g) => g.concealed)) limits.push('L-ALL-CONCEALED-TRIPLETS');
  if (kinds.every(isTerminal)) limits.push('L-ALL-TERMINALS');
  if (isNineGates(ctx)) limits.push('L-NINE-GATES');
  if (ctx.heavenly) limits.push('L-HEAVENLY');
  if (ctx.earthly) limits.push('L-EARTHLY');

  if (chows.length === 4) hand.push(hit('P-COMMON'));
  if (trips.length === 4) hand.push(hit('P-ALL-TRIPLETS'));
  suitPatterns(kinds, hand);

  if (dragonTrips.length === 3) {
    hand.push(hit('P-GREAT-DRAGONS'));
    ex.push({ id: 'H-DRAGON', by: 'P-GREAT-DRAGONS', reason: 'dragon pongs included' });
  } else if (dragonTrips.length === 2 && isDragon(pair.kind)) {
    hand.push(hit('P-SMALL-DRAGONS'));
    ex.push({ id: 'H-DRAGON', by: 'P-SMALL-DRAGONS', reason: 'dragon pongs included' });
  } else if (dragonTrips.length > 0) {
    hand.push(hit('H-DRAGON', dragonTrips.length));
  }
  if (windTrips.length === 3 && isWind(pair.kind)) {
    hand.push(hit('P-SMALL-WINDS'));
    const mixed = hand.findIndex((p) => p.id === 'P-MIXED-ONE-SUIT');
    if (mixed >= 0) {
      hand.splice(mixed, 1);
      ex.push({ id: 'P-MIXED-ONE-SUIT', by: 'P-SMALL-WINDS', reason: 'included' });
    }
  }
  if (windTrips.some((g) => windIndex(g.kind) === ctx.seatWind)) hand.push(hit('H-SEAT-WIND'));
  if (windTrips.some((g) => windIndex(g.kind) === ctx.prevailingWind)) hand.push(hit('H-PREVAILING-WIND'));

  const concealedBlocked = limits.includes('L-ALL-CONCEALED-TRIPLETS') || limits.includes('L-NINE-GATES');
  winConditions(ctx, !concealedBlocked, win, ex);
  bonusPatterns(ctx, bonus, ex);
  return finish('standard', groups, limits, hand, win, bonus, ex, config);
}

function isNineGates(ctx: WinContext): boolean {
  if (ctx.melds.length || ctx.concealed.length !== 14) return false;
  const suits = new Set(ctx.concealed.map(suitOf));
  if (suits.size !== 1 || suits.has(null)) return false;
  const base = Math.floor(ctx.concealed[0]! / 9) * 9;
  const need = [3, 1, 1, 1, 1, 1, 1, 1, 3];
  const c = countsOf(ctx.concealed);
  return need.every((n, i) => c[base + i]! >= n);
}

/** Groups for one decomposition and one placement of a claimed winning tile. */
function groupVariants(ctx: WinContext): Group[][] {
  const declared: Group[] = ctx.melds.map((m) => ({ type: m.type, kind: m.kind, concealed: m.concealed, declared: true }));
  const decs = standardDecompositions(countsOf(ctx.concealed), 4 - ctx.melds.length);
  const out: Group[][] = [];
  const claimed = ctx.method !== 'selfDraw';
  const w = ctx.winningKind;
  for (const d of decs) {
    const base: Group[] = [...declared, ...d.sets.map((s) => ({ type: s.type, kind: s.kind, concealed: true, declared: false })), { type: 'pair' as const, kind: d.pair, concealed: true, declared: false }];
    if (!claimed) {
      out.push(base);
      continue;
    }
    // A set completed by a claimed tile is not concealed (affects All Concealed Triplets).
    const n = ctx.melds.length;
    let placed = false;
    for (let i = n; i < base.length; i++) {
      const g = base[i]!;
      const contains = g.type === 'chow' ? w >= g.kind && w <= g.kind + 2 && suitOf(w) === suitOf(g.kind) : g.kind === w;
      if (!contains) continue;
      placed = true;
      out.push(base.map((x, j) => (j === i ? { ...x, concealed: g.type === 'pair' } : x)));
    }
    if (!placed) out.push(base);
  }
  return out;
}

/**
 * Scores a complete hand. Returns null if the tiles are not a winning structure.
 * The returned result may still fail the minimum (`qualifies === false`).
 */
export function scoreHand(ctx: WinContext, config: RulesetConfig): ScoreResult | null {
  if (ctx.concealed.length !== completeConcealedCount(ctx.melds)) return null;
  if (!ctx.concealed.includes(ctx.winningKind)) return null;
  const candidates: ScoreResult[] = [];
  if (isThirteenOrphans(ctx.concealed, ctx.melds)) {
    const win: PatternHit[] = [];
    const ex: Exclusion[] = [];
    winConditions(ctx, false, win, ex);
    const limits: PatternId[] = ['L-THIRTEEN-ORPHANS'];
    if (ctx.heavenly) limits.push('L-HEAVENLY');
    if (ctx.earthly) limits.push('L-EARTHLY');
    candidates.push(finish('thirteenOrphans', [], limits, [], win, [], ex, config));
  }
  if (isSevenPairs(ctx.concealed, ctx.melds)) {
    const hand: PatternHit[] = [hit('P-SEVEN-PAIRS')];
    const win: PatternHit[] = [];
    const bonus: PatternHit[] = [];
    const ex: Exclusion[] = [];
    const limits: PatternId[] = [];
    const { allHonors } = suitPatterns(ctx.concealed, hand);
    if (allHonors) limits.push('L-ALL-HONORS');
    if (ctx.heavenly) limits.push('L-HEAVENLY');
    if (ctx.earthly) limits.push('L-EARTHLY');
    winConditions(ctx, false, win, ex);
    bonusPatterns(ctx, bonus, ex);
    const groups: Group[] = [];
    const c = countsOf(ctx.concealed);
    c.forEach((n, k) => n === 2 && groups.push({ type: 'pair', kind: k, concealed: true, declared: false }));
    candidates.push(finish('sevenPairs', groups, limits, hand, win, bonus, ex, config));
  }
  for (const groups of groupVariants(ctx)) candidates.push(scoreStandard(ctx, groups, config));
  if (!candidates.length) return null;
  candidates.sort((a, b) => Number(b.qualifies) - Number(a.qualifies) || b.totalFaan - a.totalFaan || b.qualifyingFaan - a.qualifyingFaan || b.rawFaan - a.rawFaan);
  return candidates[0]!;
}

/** Convenience: a legal win must be a winning structure that meets the minimum faan. */
export function legalWin(ctx: WinContext, config: RulesetConfig): ScoreResult | null {
  const r = scoreHand(ctx, config);
  return r && r.qualifies ? r : null;
}

/** Ranks 1–9 helper re-exported for UI explanations. */
export { rankOf };
