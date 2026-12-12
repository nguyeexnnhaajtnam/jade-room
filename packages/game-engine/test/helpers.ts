import { expect } from 'vitest';
import { HKOS_V1, TILE_COUNT, isBonus, kindOf, parseKinds, type RulesetConfig, type TileId } from '@jade/rules-hkos';
import { seededRng, shuffled, type Seat } from '@jade/shared';
import { createMatch, reduce, type GameAction, type GameEvent, type MatchState } from '../src';

export interface WallSpec {
  dealer: Seat;
  /** Hands by seat (dealer 14 tiles, others 13), in notation. Unspecified seats get filler. */
  hands: Partial<Record<Seat, string>>;
  /** Successive normal draws after the deal. */
  draws?: string[];
  /** Successive replacement draws (taken from the tail). */
  tail?: string[];
  seed?: number;
}

/** Builds a 144-tile wall order that deals exactly the requested tiles (R-DEAL-1 order). */
export function buildWall(spec: WallSpec): TileId[] {
  const pool = new Map<number, TileId[]>();
  for (let id = 0; id < TILE_COUNT; id++) {
    const k = kindOf(id);
    pool.set(k, [...(pool.get(k) ?? []), id]);
  }
  const take = (k: number): TileId => {
    const list = pool.get(k);
    if (!list || !list.length) throw new Error(`no copies of kind ${k} left`);
    return list.shift()!;
  };
  const handIds = new Map<Seat, TileId[]>();
  for (const s of [0, 1, 2, 3] as Seat[]) {
    const text = spec.hands[s];
    if (text === undefined) continue;
    const kinds = parseKinds(text);
    const need = s === spec.dealer ? 14 : 13;
    if (kinds.length !== need) throw new Error(`seat ${s} needs ${need} tiles, got ${kinds.length}`);
    handIds.set(s, kinds.map(take));
  }
  const draws = (spec.draws ?? []).flatMap((d) => parseKinds(d)).map(take);
  const tail = (spec.tail ?? []).flatMap((d) => parseKinds(d)).map(take);
  // Fillers: remaining non-bonus tiles, deterministic order; bonus tiles kept just before the tail.
  const rest = shuffled([...pool.values()].flat(), seededRng(spec.seed ?? 7));
  const fillers = rest.filter((t) => !isBonus(kindOf(t)));
  const bonus = rest.filter((t) => isBonus(kindOf(t)));
  for (const s of [0, 1, 2, 3] as Seat[]) {
    if (!handIds.has(s)) handIds.set(s, fillers.splice(0, s === spec.dealer ? 14 : 13));
  }
  const order = [0, 1, 2, 3].map((i) => ((spec.dealer + i) % 4) as Seat);
  const head: TileId[] = [];
  const cursor = new Map<Seat, number>(order.map((s) => [s, 0]));
  const give = (s: Seat, n: number) => {
    const ids = handIds.get(s)!;
    const c = cursor.get(s)!;
    head.push(...ids.slice(c, c + n));
    cursor.set(s, c + n);
  };
  for (let r = 0; r < 3; r++) for (const s of order) give(s, 4);
  for (const s of order) give(s, 1);
  give(spec.dealer, 1);
  head.push(...draws);
  const wall = [...head, ...fillers, ...bonus, ...tail.slice().reverse()];
  expect(wall.length).toBe(TILE_COUNT);
  return wall;
}

export function start(spec: WallSpec, config: RulesetConfig = HKOS_V1): MatchState {
  const s = createMatch({ type: 'CREATE_MATCH', matchId: 'm1', config, initialDealer: spec.dealer });
  return ok(s, { type: 'START_HAND', wallOrder: buildWall(spec) }).state;
}

export function ok(state: MatchState, action: GameAction): { state: MatchState; events: readonly GameEvent[] } {
  const r = reduce(state, action);
  if (!r.ok) throw new Error(`${action.type} rejected: ${r.error.code} ${r.error.message}`);
  expect(r.state.version).toBe(state.version + 1);
  return { state: r.state, events: r.events };
}

export function fail(state: MatchState, action: GameAction, code: string): void {
  const r = reduce(state, action);
  expect(r.ok).toBe(false);
  if (!r.ok) expect(r.error.code).toBe(code);
}

/** Tile id of a kind in a seat's concealed hand. */
export function tileIn(state: MatchState, seat: Seat, kindText: string): TileId {
  const k = parseKinds(kindText)[0]!;
  const t = state.seats[seat]!.hand.find((x) => kindOf(x) === k);
  if (t === undefined) throw new Error(`seat ${seat} has no ${kindText}`);
  return t;
}

/** Applies the server's automatic actions (draws, settlement). */
export function auto(state: MatchState): MatchState {
  let s = state;
  for (;;) {
    const p = s.phase;
    if (p.type === 'awaitingDraw') s = ok(s, { type: 'DRAW_TILE', seat: p.seat }).state;
    else return s;
  }
}
