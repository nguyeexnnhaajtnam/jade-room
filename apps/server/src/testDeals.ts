/**
 * Deterministic deals for end-to-end tests ONLY (enabled with JADE_TEST_DEALS=rotating-win).
 * Production always shuffles with the CSPRNG. Each hand: the seat after the dealer is dealt
 * 111m 234m 567m 999m + Red Dragon and draws the second Red Dragon first, so a browser test
 * can finish a match in four hands. Walls remain valid permutations of all 144 tiles.
 */
import { TILE_COUNT, isBonus, kindOf } from '@jade/rules-hkos';
import { seededRng, shuffled, type Seat } from '@jade/shared';

const RD = 31;
const WINNER_KINDS = [0, 0, 0, 1, 2, 3, 4, 5, 6, 8, 8, 8, RD];

export function rotatingWinWall(handNumber: number, dealer: Seat): number[] {
  const pool = new Map<number, number[]>();
  for (let id = 0; id < TILE_COUNT; id++) pool.set(kindOf(id), [...(pool.get(kindOf(id)) ?? []), id]);
  const take = (k: number) => pool.get(k)!.shift()!;
  const winner = ((dealer + 1) % 4) as Seat;
  const hands = new Map<Seat, number[]>([[winner, WINNER_KINDS.map(take)]]);
  const firstDraw = take(RD);
  const rest = shuffled([...pool.values()].flat(), seededRng(1000 + handNumber));
  const fillers = rest.filter((t) => !isBonus(kindOf(t)));
  const bonus = rest.filter((t) => isBonus(kindOf(t)));
  for (const s of [0, 1, 2, 3] as Seat[]) if (!hands.has(s)) hands.set(s, fillers.splice(0, s === dealer ? 14 : 13));
  const order = [0, 1, 2, 3].map((i) => ((dealer + i) % 4) as Seat);
  const head: number[] = [];
  const cursor = new Map<Seat, number>();
  const give = (s: Seat, n: number) => {
    const c = cursor.get(s) ?? 0;
    head.push(...hands.get(s)!.slice(c, c + n));
    cursor.set(s, c + n);
  };
  for (let r = 0; r < 3; r++) for (const s of order) give(s, 4);
  for (const s of order) give(s, 1);
  give(dealer, 1);
  const wall = [...head, firstDraw, ...fillers, ...bonus];
  if (wall.length !== TILE_COUNT || new Set(wall).size !== TILE_COUNT) throw new Error('bad test wall');
  return wall;
}
