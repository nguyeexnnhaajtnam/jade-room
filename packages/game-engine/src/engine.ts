/**
 * Deterministic HKOS_V1 reducer. Pure: no clocks, no I/O, no randomness — the wall
 * order and initial dealer arrive inside actions (secure RNG in production, seeded in tests).
 * Rule ids refer to docs/ruleset.md.
 */
import {
  TILE_COUNT,
  isBonus,
  isSuited,
  kindOf,
  legalWin,
  rankOf,
  settleWin,
  suitOf,
  validateConfig,
  type Kind,
  type Meld,
  type ScoreResult,
  type TileId,
  type WinMethod,
} from '@jade/rules-hkos';
import { nextSeat, type Seat } from '@jade/shared';
import type {
  ClaimOption,
  ClaimResponse,
  GameAction,
  GameError,
  GameEvent,
  HandOutcome,
  MatchState,
  MeldRecord,
  Phase,
  ReduceResult,
  SeatState,
  Settlement,
} from './types';

const SEAT_LIST: readonly Seat[] = [0, 1, 2, 3];

class Reject extends Error {
  constructor(readonly gameError: GameError) {
    super(gameError.message);
  }
}
const reject = (code: GameError['code'], message: string): never => {
  throw new Reject({ code, message });
};

/** Mutable working copy used inside one reduce call. */
interface Draft {
  matchId: string;
  config: MatchState['config'];
  version: number;
  initialDealer: Seat;
  dealer: Seat;
  prevailingWind: number;
  handNumber: number;
  scores: number[];
  wall: TileId[];
  seats: { hand: TileId[]; melds: MeldRecord[]; bonus: TileId[]; discards: TileId[] }[];
  phase: Phase;
  dealerFirstDiscard: boolean;
  interrupted: boolean;
  lastSettlement: Settlement | null;
  history: Settlement[];
}

const emptySeats = () => SEAT_LIST.map(() => ({ hand: [] as TileId[], melds: [] as MeldRecord[], bonus: [] as TileId[], discards: [] as TileId[] }));

function toDraft(s: MatchState): Draft {
  return {
    ...s,
    scores: s.scores.slice(),
    wall: s.wall.slice(),
    seats: s.seats.map((x) => ({ hand: x.hand.slice(), melds: x.melds.slice(), bonus: x.bonus.slice(), discards: x.discards.slice() })),
    history: s.history.slice(),
  };
}

export const seatWindOf = (state: Pick<MatchState, 'dealer'>, seat: Seat) => (seat - state.dealer + 4) % 4;

/** Live tiles available to normal draws (R-WALL-2). */
export const liveWallCount = (state: Pick<MatchState, 'wall' | 'config'>) => Math.max(0, state.wall.length - state.config.deadWallSize);

const kindsOf = (ids: readonly TileId[]) => ids.map(kindOf);
const toMeld = (m: MeldRecord): Meld => ({ type: m.type, kind: m.kind, concealed: m.concealed });

function removeTile(list: TileId[], tile: TileId): void {
  const i = list.indexOf(tile);
  if (i < 0) reject('ILLEGAL_TILE', `tile ${tile} is not there`);
  list.splice(i, 1);
}

function tilesOfKind(list: readonly TileId[], kind: Kind): TileId[] {
  return list.filter((t) => kindOf(t) === kind);
}

/** Replacement draw from the tail, resolving bonus tiles (R-WALL-4, R-TURN-2). Returns null if the wall is empty. */
function replacementDraw(d: Draft, seat: Seat, events: GameEvent[]): TileId | null {
  for (;;) {
    const t = d.wall.pop();
    if (t === undefined) return null;
    events.push({ type: 'tileDrawn', seat, tile: t, replacement: true, privateTo: seat });
    if (isBonus(kindOf(t))) {
      d.seats[seat]!.bonus.push(t);
      events.push({ type: 'bonusExposed', seat, tile: t });
      continue;
    }
    d.seats[seat]!.hand.push(t);
    return t;
  }
}

function winContextFor(d: Draft, seat: Seat, concealed: readonly TileId[], winning: TileId, method: WinMethod, extra: { lastTile?: boolean; kongChain?: number; heavenly?: boolean; earthly?: boolean }) {
  const s = d.seats[seat]!;
  return {
    concealed: kindsOf(concealed),
    melds: s.melds.map(toMeld),
    winningKind: kindOf(winning),
    method,
    seatWind: seatWindOf(d, seat),
    prevailingWind: d.prevailingWind,
    bonus: kindsOf(s.bonus),
    lastTile: extra.lastTile ?? false,
    kongChain: extra.kongChain ?? 0,
    heavenly: extra.heavenly ?? false,
    earthly: extra.earthly ?? false,
  };
}

/** R-CLAIM-1: claim options for every other seat on a discard or robbable kong tile. */
function claimOptions(d: Draft, from: Seat, tile: TileId, reason: 'discard' | 'robKong'): Partial<Record<Seat, ClaimOption[]>> {
  const k = kindOf(tile);
  const out: Partial<Record<Seat, ClaimOption[]>> = {};
  const earthly = reason === 'discard' && from === d.dealer && d.dealerFirstDiscard && !d.interrupted;
  for (const seat of SEAT_LIST) {
    if (seat === from) continue;
    const s = d.seats[seat]!;
    const opts: ClaimOption[] = [];
    const win = legalWin(winContextFor(d, seat, [...s.hand, tile], tile, reason === 'robKong' ? 'robKong' : 'discard', { earthly }), d.config);
    if (win) opts.push({ type: 'win', faan: win.totalFaan });
    if (reason === 'discard') {
      const same = tilesOfKind(s.hand, k);
      if (same.length >= 3 && d.wall.length > 0) opts.push({ type: 'kong' });
      if (same.length >= 2) opts.push({ type: 'pong' });
      if (seat === nextSeat(from) && isSuited(k)) {
        const r = rankOf(k);
        for (const [a, b] of [
          [-2, -1],
          [-1, 1],
          [1, 2],
        ] as const) {
          const ka = k + a;
          const kb = k + b;
          if (r + a < 1 || r + b > 9 || suitOf(ka) !== suitOf(k) || suitOf(kb) !== suitOf(k)) continue;
          const ta = tilesOfKind(s.hand, ka)[0];
          const tb = tilesOfKind(s.hand, kb)[0];
          if (ta !== undefined && tb !== undefined) opts.push({ type: 'chow', tiles: [ta, tb] });
        }
      }
    }
    if (opts.length) out[seat] = opts;
  }
  return out;
}

function enterSelfAction(d: Draft, seat: Seat, drawn: TileId | null, source: 'deal' | 'draw' | 'replacement' | 'claim', kongChain: number, lastTile: boolean): void {
  d.phase = { type: 'selfAction', seat, drawn, source, kongChain, lastTile };
}

function endExhaustive(d: Draft, events: GameEvent[]): void {
  const outcome: HandOutcome = { type: 'exhaustive' };
  d.phase = { type: 'handEnded', outcome };
  events.push({ type: 'exhaustiveDraw' });
}

function endWin(d: Draft, winner: Seat, method: WinMethod, payer: Seat | null, winningTile: TileId, score: ScoreResult, events: GameEvent[]): void {
  const outcome = { type: 'win' as const, winner, method, payer, winningTile, score };
  d.phase = { type: 'handEnded', outcome };
  events.push({ type: 'handWon', outcome });
}

function deal(d: Draft, wallOrder: readonly TileId[], events: GameEvent[]): void {
  validateWallOrder(wallOrder);
  d.wall = wallOrder.slice();
  d.seats = emptySeats();
  d.dealerFirstDiscard = true;
  d.interrupted = false;
  d.handNumber += 1;
  events.push({ type: 'handStarted', handNumber: d.handNumber, dealer: d.dealer, prevailingWind: d.prevailingWind });
  // R-DEAL-1: 3 rounds of 4, then 1 each, then the dealer's 14th.
  const order = [0, 1, 2, 3].map((i) => ((d.dealer + i) % 4) as Seat);
  const take = (seat: Seat, n: number) => {
    for (let i = 0; i < n; i++) d.seats[seat]!.hand.push(d.wall.shift()!);
  };
  for (let r = 0; r < 3; r++) for (const s of order) take(s, 4);
  for (const s of order) take(s, 1);
  take(d.dealer, 1);
  // R-DEAL-2: bonus replacement, dealer first, repeated until nobody holds a bonus tile.
  let changed = true;
  while (changed) {
    changed = false;
    for (const s of order) {
      for (const t of d.seats[s]!.hand.filter((x) => isBonus(kindOf(x)))) {
        removeTile(d.seats[s]!.hand, t);
        d.seats[s]!.bonus.push(t);
        events.push({ type: 'bonusExposed', seat: s, tile: t });
        changed = true;
        const r = d.wall.pop();
        if (r === undefined) reject('INVALID_PAYLOAD', 'wall exhausted during deal');
        d.seats[s]!.hand.push(r!);
        events.push({ type: 'tileDrawn', seat: s, tile: r!, replacement: true, privateTo: s });
      }
    }
  }
  enterSelfAction(d, d.dealer, null, 'deal', 0, false);
}

export function validateWallOrder(wallOrder: readonly TileId[]): void {
  if (wallOrder.length !== TILE_COUNT) reject('INVALID_PAYLOAD', 'wall must contain 144 tiles');
  const seen = new Set<number>();
  for (const t of wallOrder) {
    if (!Number.isInteger(t) || t < 0 || t >= TILE_COUNT || seen.has(t)) reject('INVALID_PAYLOAD', 'wall must be a permutation of 0..143');
    seen.add(t);
  }
}

function requireSelf(d: Draft, seat: Seat): Extract<Phase, { type: 'selfAction' }> {
  const p = d.phase;
  if (p.type !== 'selfAction') return reject('WRONG_PHASE', `cannot act during ${p.type}`);
  if (p.seat !== seat) return reject('NOT_YOUR_TURN', `it is seat ${p.seat}'s turn`);
  return p;
}

/** Score for a self-draw win in the current self-action, or null. */
function selfDrawWin(d: Draft, p: Extract<Phase, { type: 'selfAction' }>): ScoreResult | null {
  if (p.source === 'claim') return null;
  const s = d.seats[p.seat]!;
  const winning = p.drawn ?? s.hand[s.hand.length - 1];
  if (winning === undefined) return null;
  return legalWin(
    winContextFor(d, p.seat, s.hand, winning, 'selfDraw', {
      lastTile: p.lastTile,
      kongChain: p.source === 'replacement' ? p.kongChain : 0,
      heavenly: p.source === 'deal' && p.seat === d.dealer,
    }),
    d.config,
  );
}

/** Concealed / added kong options for the current self-action. */
export function kongOptions(state: Pick<MatchState, 'seats' | 'wall' | 'phase'>, seat: Seat): { mode: 'concealed' | 'added'; kind: Kind }[] {
  const p = state.phase;
  if (p.type !== 'selfAction' || p.seat !== seat || p.source === 'claim' || state.wall.length === 0) return [];
  const s = state.seats[seat]!;
  const counts = new Map<Kind, number>();
  for (const t of s.hand) counts.set(kindOf(t), (counts.get(kindOf(t)) ?? 0) + 1);
  const out: { mode: 'concealed' | 'added'; kind: Kind }[] = [];
  for (const [k, n] of counts) if (n === 4) out.push({ mode: 'concealed', kind: k });
  for (const m of s.melds) if (m.type === 'pong' && counts.has(m.kind)) out.push({ mode: 'added', kind: m.kind });
  return out;
}

function completeAddedKong(d: Draft, seat: Seat, meldIndex: number, tile: TileId, kongChain: number, events: GameEvent[]): void {
  const s = d.seats[seat]!;
  removeTile(s.hand, tile);
  const pong = s.melds[meldIndex]!;
  const kong: MeldRecord = { ...pong, type: 'kong', tiles: [...pong.tiles, tile] };
  s.melds[meldIndex] = kong;
  events.push({ type: 'kongDeclared', seat, mode: 'added', meld: kong });
  const r = replacementDraw(d, seat, events);
  if (r === null) return endExhaustive(d, events);
  enterSelfAction(d, seat, r, 'replacement', kongChain + 1, false);
}

function openClaimWindow(d: Draft, reason: 'discard' | 'robKong', from: Seat, tile: TileId, meldIndex: number | null, kongChain: number, events: GameEvent[]): boolean {
  const options = claimOptions(d, from, tile, reason);
  const eligible = (Object.keys(options).map(Number) as Seat[]).sort();
  if (!eligible.length) return false;
  d.phase = { type: 'claimWindow', reason, from, tile, options, responses: {}, meldIndex, kongChain };
  events.push({ type: 'claimWindowOpened', reason, from, tile, eligible });
  return true;
}

/** R-CLAIM-3/4: resolution independent of response arrival order. */
function resolveClaims(d: Draft, events: GameEvent[]): void {
  const p = d.phase;
  if (p.type !== 'claimWindow') return reject('WRONG_PHASE', 'no claim window');
  const order = [1, 2, 3].map((i) => ((p.from + i) % 4) as Seat);
  const resp = (s: Seat): ClaimResponse => p.responses[s] ?? { type: 'pass' };
  const winner = order.find((s) => resp(s).type === 'win');
  if (winner !== undefined) {
    events.push({ type: 'claimResolved', winner, claim: 'win' });
    const method: WinMethod = p.reason === 'robKong' ? 'robKong' : 'discard';
    if (p.reason === 'discard') removeTile(d.seats[p.from]!.discards, p.tile);
    else removeTile(d.seats[p.from]!.hand, p.tile);
    const ws = d.seats[winner]!;
    ws.hand.push(p.tile);
    const earthly = p.reason === 'discard' && p.from === d.dealer && d.dealerFirstDiscard && !d.interrupted;
    const score = legalWin(winContextFor(d, winner, ws.hand, p.tile, method, { earthly }), d.config);
    if (!score) return reject('NOT_ELIGIBLE', 'win no longer legal');
    return endWin(d, winner, method, p.from, p.tile, score!, events);
  }
  if (p.reason === 'robKong') {
    events.push({ type: 'claimResolved', winner: null, claim: 'none' });
    return completeAddedKong(d, p.from, p.meldIndex!, p.tile, p.kongChain, events);
  }
  const meldSeat = order.find((s) => resp(s).type === 'pong' || resp(s).type === 'kong');
  const chowSeat = order.find((s) => resp(s).type === 'chow');
  const claimant = meldSeat ?? chowSeat;
  if (claimant === undefined) {
    events.push({ type: 'claimResolved', winner: null, claim: 'none' });
    d.dealerFirstDiscard = d.dealerFirstDiscard && p.from !== d.dealer;
    d.phase = { type: 'awaitingDraw', seat: nextSeat(p.from) };
    return;
  }
  const r = resp(claimant);
  const s = d.seats[claimant]!;
  const k = kindOf(p.tile);
  removeTile(d.seats[p.from]!.discards, p.tile);
  d.interrupted = true;
  d.dealerFirstDiscard = false;
  events.push({ type: 'claimResolved', winner: claimant, claim: r.type });
  if (r.type === 'chow') {
    for (const t of r.tiles) removeTile(s.hand, t);
    const kinds = [k, ...r.tiles.map(kindOf)].sort((a, b) => a - b);
    const meld: MeldRecord = { type: 'chow', kind: kinds[0]!, tiles: [...r.tiles, p.tile], concealed: false, claimedFrom: p.from, claimedTile: p.tile };
    s.melds.push(meld);
    events.push({ type: 'meldMade', seat: claimant, meld, from: p.from });
    return enterSelfAction(d, claimant, null, 'claim', 0, false);
  }
  const n = r.type === 'kong' ? 3 : 2;
  const own = tilesOfKind(s.hand, k).slice(0, n);
  for (const t of own) removeTile(s.hand, t);
  const meld: MeldRecord = { type: r.type === 'kong' ? 'kong' : 'pong', kind: k, tiles: [...own, p.tile], concealed: false, claimedFrom: p.from, claimedTile: p.tile };
  s.melds.push(meld);
  if (r.type === 'kong') {
    events.push({ type: 'kongDeclared', seat: claimant, mode: 'exposed', meld });
    const rep = replacementDraw(d, claimant, events);
    if (rep === null) return endExhaustive(d, events);
    return enterSelfAction(d, claimant, rep, 'replacement', 1, false);
  }
  events.push({ type: 'meldMade', seat: claimant, meld, from: p.from });
  enterSelfAction(d, claimant, null, 'claim', 0, false);
}

function respond(d: Draft, seat: Seat, response: ClaimResponse, events: GameEvent[]): void {
  const p = d.phase;
  if (p.type !== 'claimWindow') return reject('WRONG_PHASE', `cannot claim during ${p.type}`);
  const opts = p.options[seat];
  if (!opts) return reject('NOT_ELIGIBLE', 'no claim available for this seat');
  if (p.responses[seat]) return reject('ALREADY_RESPONDED', 'already responded to this claim window');
  if (response.type !== 'pass') {
    const ok = opts.some((o) => {
      if (o.type !== response.type) return false;
      if (o.type === 'chow' && response.type === 'chow') {
        // Any two concealed tiles of the offered kinds are accepted.
        const s = d.seats[seat]!;
        const want = o.tiles.map(kindOf).sort((a, b) => a - b);
        const got = response.tiles.map((t) => (s.hand.includes(t) ? kindOf(t) : -1)).sort((a, b) => a - b);
        return response.tiles[0] !== response.tiles[1] && want[0] === got[0] && want[1] === got[1];
      }
      return true;
    });
    if (!ok) return reject('NOT_ELIGIBLE', `${response.type} is not available`);
  }
  d.phase = { ...p, responses: { ...p.responses, [seat]: response } };
  const allIn = (Object.keys(p.options).map(Number) as Seat[]).every((s) => (d.phase as typeof p).responses[s]);
  if (allIn) resolveClaims(d, events);
}

function settle(d: Draft, events: GameEvent[]): void {
  const p = d.phase;
  if (p.type !== 'handEnded') return reject('WRONG_PHASE', 'hand has not ended');
  const outcome = p.outcome;
  let deltas = [0, 0, 0, 0];
  let transfers: Settlement['transfers'] = [];
  let base = 0;
  if (outcome.type === 'win') {
    const s = settleWin(outcome.winner, outcome.payer, outcome.score.totalFaan, d.config);
    deltas = s.deltas;
    transfers = s.transfers;
    base = s.base;
  }
  // R-MATCH-1/2/3.
  const dealerStays = outcome.type === 'exhaustive' || outcome.winner === d.dealer;
  const settlement: Settlement = { handNumber: d.handNumber, outcome, deltas, transfers, basePoints: base, dealer: d.dealer, prevailingWind: d.prevailingWind, dealerStays };
  d.scores = d.scores.map((v, i) => v + deltas[i]!);
  d.lastSettlement = settlement;
  d.history.push(settlement);
  events.push({ type: 'handSettled', settlement });
  if (!dealerStays) {
    d.dealer = nextSeat(d.dealer);
    if (d.dealer === d.initialDealer) d.prevailingWind += 1;
  }
  if (d.prevailingWind >= d.config.rounds) {
    d.phase = { type: 'matchOver' };
    events.push({ type: 'matchEnded', scores: d.scores.slice() });
  } else {
    d.phase = { type: 'handSettled' };
  }
}

function apply(d: Draft, a: GameAction, events: GameEvent[]): void {
  if (d.phase.type === 'matchOver') reject('MATCH_OVER', 'the match is over');
  switch (a.type) {
    case 'CREATE_MATCH':
      return reject('WRONG_PHASE', 'match already exists');
    case 'START_HAND':
      if (d.phase.type !== 'awaitingHandStart') reject('WRONG_PHASE', 'hand already started');
      return deal(d, a.wallOrder, events);
    case 'START_NEXT_HAND':
      if (d.phase.type !== 'handSettled') reject('WRONG_PHASE', 'current hand not settled');
      return deal(d, a.wallOrder, events);
    case 'DRAW_TILE': {
      const p = d.phase;
      if (p.type !== 'awaitingDraw') return reject('WRONG_PHASE', `cannot draw during ${p.type}`);
      if (p.seat !== a.seat) return reject('NOT_YOUR_TURN', `seat ${p.seat} draws next`);
      if (liveWallCount(d) === 0) return endExhaustive(d, events); // R-WALL-3
      const t = d.wall.shift()!;
      const lastTile = liveWallCount(d) === 0;
      events.push({ type: 'tileDrawn', seat: a.seat, tile: t, replacement: false, privateTo: a.seat });
      if (!isBonus(kindOf(t))) {
        d.seats[a.seat]!.hand.push(t);
        return enterSelfAction(d, a.seat, t, 'draw', 0, lastTile);
      }
      d.seats[a.seat]!.bonus.push(t);
      events.push({ type: 'bonusExposed', seat: a.seat, tile: t });
      const r = replacementDraw(d, a.seat, events);
      if (r === null) return endExhaustive(d, events);
      return enterSelfAction(d, a.seat, r, 'draw', 0, lastTile);
    }
    case 'DISCARD_TILE': {
      const p = requireSelf(d, a.seat);
      const s = d.seats[a.seat]!;
      if (!s.hand.includes(a.tile)) return reject('ILLEGAL_TILE', 'tile is not in your hand');
      removeTile(s.hand, a.tile);
      s.discards.push(a.tile);
      events.push({ type: 'tileDiscarded', seat: a.seat, tile: a.tile });
      void p;
      if (!openClaimWindow(d, 'discard', a.seat, a.tile, null, 0, events)) {
        if (a.seat === d.dealer) d.dealerFirstDiscard = false;
        d.phase = { type: 'awaitingDraw', seat: nextSeat(a.seat) };
      }
      return;
    }
    case 'CLAIM_WIN': {
      if (d.phase.type === 'claimWindow') return respond(d, a.seat, { type: 'win' }, events);
      const p = requireSelf(d, a.seat);
      const score = selfDrawWin(d, p);
      if (!score) return reject('NOT_ELIGIBLE', 'no legal self-drawn win');
      const s = d.seats[a.seat]!;
      return endWin(d, a.seat, 'selfDraw', null, p.drawn ?? s.hand[s.hand.length - 1]!, score!, events);
    }
    case 'CLAIM_PONG':
      return respond(d, a.seat, { type: 'pong' }, events);
    case 'CLAIM_CHOW':
      if (!Array.isArray(a.tiles) || a.tiles.length !== 2) return reject('INVALID_PAYLOAD', 'chow needs two tiles');
      return respond(d, a.seat, { type: 'chow', tiles: [a.tiles[0]!, a.tiles[1]!] }, events);
    case 'PASS':
      return respond(d, a.seat, { type: 'pass' }, events);
    case 'DECLARE_KONG': {
      if (a.mode === 'exposed') return respond(d, a.seat, { type: 'kong' }, events);
      const p = requireSelf(d, a.seat);
      const opt = kongOptions(d, a.seat).find((o) => o.mode === a.mode && o.kind === a.kind);
      if (!opt) return reject('NOT_ELIGIBLE', `no ${a.mode} kong of that tile`);
      const s = d.seats[a.seat]!;
      d.interrupted = true;
      if (a.mode === 'concealed') {
        const tiles = tilesOfKind(s.hand, opt!.kind);
        for (const t of tiles) removeTile(s.hand, t);
        const meld: MeldRecord = { type: 'kong', kind: opt!.kind, tiles, concealed: true, claimedFrom: null, claimedTile: null };
        s.melds.push(meld);
        events.push({ type: 'kongDeclared', seat: a.seat, mode: 'concealed', meld });
        const r = replacementDraw(d, a.seat, events);
        if (r === null) return endExhaustive(d, events);
        return enterSelfAction(d, a.seat, r, 'replacement', p.kongChain + 1, false);
      }
      const meldIndex = s.melds.findIndex((m) => m.type === 'pong' && m.kind === opt!.kind);
      const tile = tilesOfKind(s.hand, opt!.kind)[0]!;
      // R-ROB-1: others may rob the added tile before the kong completes.
      if (openClaimWindow(d, 'robKong', a.seat, tile, meldIndex, p.kongChain, events)) return;
      return completeAddedKong(d, a.seat, meldIndex, tile, p.kongChain, events);
    }
    case 'RESOLVE_CLAIMS':
      return resolveClaims(d, events);
    case 'SETTLE_HAND':
      return settle(d, events);
    default:
      return reject('INVALID_PAYLOAD', `unknown action type ${String((a as { type?: unknown }).type)}`);
  }
}

export function createMatch(a: Extract<GameAction, { type: 'CREATE_MATCH' }>): MatchState {
  const errs = validateConfig(a.config);
  if (errs.length) throw new Error(`invalid config: ${errs.join(', ')}`);
  return {
    matchId: a.matchId,
    config: a.config,
    version: 1,
    initialDealer: a.initialDealer,
    dealer: a.initialDealer,
    prevailingWind: 0,
    handNumber: 0,
    scores: [0, 0, 0, 0],
    wall: [],
    seats: emptySeats(),
    phase: { type: 'awaitingHandStart' },
    dealerFirstDiscard: true,
    interrupted: false,
    lastSettlement: null,
    history: [],
  };
}

/** The single entry point for state changes. Never mutates `state`. */
export function reduce(state: MatchState, action: GameAction): ReduceResult {
  const d = toDraft(state);
  const events: GameEvent[] = [];
  try {
    apply(d, action, events);
  } catch (e) {
    if (e instanceof Reject) return { ok: false, error: e.gameError };
    throw e;
  }
  d.version = state.version + 1;
  const next = d as unknown as MatchState;
  const broken = checkInvariants(next);
  if (broken) throw new Error(`invariant violated after ${action.type}: ${broken}`);
  return { ok: true, state: next, events };
}

/** R-TILE-2: every physical tile is in exactly one place (after the first deal). Returns an error string or null. */
export function checkInvariants(s: MatchState): string | null {
  if (s.phase.type === 'awaitingHandStart') return null;
  const seen = new Uint8Array(TILE_COUNT);
  const mark = (t: TileId, where: string): string | null => {
    if (seen[t]) return `tile ${t} duplicated (${where})`;
    seen[t] = 1;
    return null;
  };
  for (const t of s.wall) {
    const e = mark(t, 'wall');
    if (e) return e;
  }
  for (const [i, seat] of s.seats.entries()) {
    for (const t of [...seat.hand, ...seat.bonus, ...seat.discards, ...seat.melds.flatMap((m) => m.tiles)]) {
      const e = mark(t, `seat ${i}`);
      if (e) return e;
    }
    for (const t of seat.hand) if (isBonus(kindOf(t))) return `bonus tile ${t} in seat ${i} hand`;
    for (const m of seat.melds) {
      if (m.tiles.length !== (m.type === 'kong' ? 4 : 3)) return `bad meld size at seat ${i}`;
    }
  }
  const total = seen.reduce((a, b) => a + b, 0);
  if (total !== TILE_COUNT) return `tile count ${total} != 144`;
  // Hand sizes: 13 + kong count, +1 when it is this seat's self-action (after draw/claim).
  for (const seat of [0, 1, 2, 3] as Seat[]) {
    const ss = s.seats[seat]!;
    const expected = 13 - 3 * ss.melds.length + (s.phase.type === 'selfAction' && s.phase.seat === seat ? 1 : 0);
    const won = s.phase.type === 'handEnded' && s.phase.outcome.type === 'win' && s.phase.outcome.winner === seat;
    const robbing = s.phase.type === 'claimWindow' && s.phase.reason === 'robKong' && s.phase.from === seat;
    if (ss.hand.length !== expected + (won ? 1 : 0) + (robbing ? 1 : 0)) {
      if (!(s.phase.type === 'handEnded' || s.phase.type === 'handSettled' || s.phase.type === 'matchOver')) {
        return `seat ${seat} holds ${ss.hand.length} concealed tiles, expected ${expected}`;
      }
    }
  }
  const sum = s.scores.reduce((a, b) => a + b, 0);
  if (sum !== 0) return `scores sum to ${sum}`;
  return null;
}

export type { SeatState };
