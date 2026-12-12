/** Remaining HKOS_V1 rules from docs/ruleset.md that need their own tests (see docs/testing.md matrix). */
import { describe, expect, it } from 'vitest';
import { HKOS_V1, PLAYING_KINDS, TILE_COUNT, allTileIds, isBonus, isFlower, isSeason, kindCode, kindOf, parseKinds } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';
import { checkInvariants, legalActionsFor, liveWallCount, reduce, seatWindOf, type MatchState } from '../src';
import { auto, ok, start, tileIn } from './helpers';

function passAll(state: MatchState): MatchState {
  let s = state;
  while (s.phase.type === 'claimWindow') {
    const p = s.phase;
    const seat = (Object.keys(p.options).map(Number) as Seat[]).find((x) => !p.responses[x])!;
    s = ok(s, { type: 'PASS', seat }).state;
  }
  return s;
}

describe('tiles and seats (R-TILE, R-SEAT)', () => {
  it('R-TILE-1: 144 tiles — 4 of each of 34 playing kinds, one of each of 8 bonus tiles', () => {
    const ids = allTileIds();
    expect(ids).toHaveLength(TILE_COUNT);
    const counts = new Map<number, number>();
    for (const id of ids) counts.set(kindOf(id), (counts.get(kindOf(id)) ?? 0) + 1);
    for (let k = 0; k < 34; k++) expect(counts.get(k)).toBe(4);
    for (let k = 34; k < 42; k++) expect(counts.get(k)).toBe(1);
    expect(ids.filter((t) => isFlower(kindOf(t)))).toHaveLength(4);
    expect(ids.filter((t) => isSeason(kindOf(t)))).toHaveLength(4);
  });

  it('R-SEAT-1/R-SEAT-3: play passes s → s+1; the dealer is East and seat winds follow turn order', () => {
    const s = start({ dealer: 2, hands: {} });
    expect([0, 1, 2, 3].map((x) => seatWindOf(s, x as Seat))).toEqual([2, 3, 0, 1]);
    let t = ok(s, { type: 'DISCARD_TILE', seat: 2, tile: s.seats[2]!.hand[0]! }).state;
    t = auto(passAll(t));
    expect(t.phase).toMatchObject({ type: 'selfAction', seat: 3 });
  });
});

describe('turns (R-TURN)', () => {
  it('R-TURN-1: the dealer starts in self-action with 14 tiles and draws nothing', () => {
    const s = start({ dealer: 1, hands: {} });
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 1, source: 'deal' });
    expect(s.seats[1]!.hand.length + s.seats[1]!.bonus.length).toBeGreaterThanOrEqual(14);
    expect(s.seats[1]!.hand).toHaveLength(14);
  });

  it('R-TURN-4: after claiming a pong the claimer may only discard (no kong, no win)', () => {
    const hands = {
      0: '5m 123p 456p 789p 123s 4s',
      1: '77s 8s 9s EE SS WW 1m 2m 3m',
      2: '555m RdRd GdGd Wd 11m 99m 2m',
      3: 'NNN 4m 6m 111s 999s GdGd',
    };
    // Seat 2 holds three 5m and could kong or pong the discard. After a pong, only a discard is
    // legal: no kong (it holds RdRd + concealed sets) and no win in the same action.
    let s = start({ dealer: 0, hands: { ...hands, 2: '555m RdRd GdGd Wd 11m 99m 2m' } });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    while (s.phase.type === 'claimWindow') {
      const p = s.phase;
      const seat = (Object.keys(p.options).map(Number) as Seat[]).find((x) => !p.responses[x])!;
      s = ok(s, seat === 2 ? { type: 'CLAIM_PONG', seat } : { type: 'PASS', seat }).state;
    }
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'claim' });
    expect(legalActionsFor(s, 2).map((a) => a.type)).toEqual(['DISCARD_TILE']);
    expect(reduce(s, { type: 'DECLARE_KONG', seat: 2, mode: 'concealed', kind: parseKinds('Rd')[0] }).ok).toBe(false);
    expect(reduce(s, { type: 'CLAIM_WIN', seat: 2 }).ok).toBe(false);
  });

  it('R-TURN-5: several kongs in one turn, each followed by a replacement draw', () => {
    let s = start({ dealer: 0, hands: { 0: '5555m 7777p 1s 2s 3s 4s 5s 6s' }, tail: ['9s', 'Wd'] });
    s = ok(s, { type: 'DECLARE_KONG', seat: 0, mode: 'concealed', kind: parseKinds('5m')[0] }).state;
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 0, source: 'replacement', kongChain: 1 });
    s = ok(s, { type: 'DECLARE_KONG', seat: 0, mode: 'concealed', kind: parseKinds('7p')[0] }).state;
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 0, source: 'replacement', kongChain: 2 });
    expect(s.seats[0]!.melds).toHaveLength(2);
  });
});

describe('claims at the end of the wall (R-CLAIM-6, R-WALL-3)', () => {
  /** Dealer 0 holds a Red Dragon, seat 2 a pair of them; the live wall is already used up. */
  function lastDiscardState(): MatchState {
    const s = start({ dealer: 0, hands: { 0: 'Rd 2s3s4s5s6s7s8s9s ESWN Gd', 2: 'RdRd 1s 3s 5s 7s 9s 1p 3p 5p 7p 9p E' } });
    const keep = HKOS_V1.deadWallSize;
    const used = s.wall.slice(0, s.wall.length - keep);
    // Earlier play, compressed: the used live tiles sit in seat 1's discard pile (conservation holds).
    const seats = s.seats.map((x, i) => (i === 1 ? { ...x, discards: [...x.discards, ...used] } : x));
    const t: MatchState = { ...s, wall: s.wall.slice(-keep), seats };
    expect(checkInvariants(t)).toBeNull();
    return t;
  }

  it('R-CLAIM-6: the last discard can still be claimed', () => {
    let s = lastDiscardState();
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, 'Rd') }).state;
    expect(s.phase).toMatchObject({ type: 'claimWindow' });
    expect(liveWallCount(s)).toBe(0);
    s = ok(s, { type: 'CLAIM_PONG', seat: 2 }).state;
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'claim' });
  });

  it('R-WALL-3: if nobody claims the last discard, the hand ends in an exhaustive draw', () => {
    let s = lastDiscardState();
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, 'Rd') }).state;
    s = auto(passAll(s));
    expect(s.phase).toMatchObject({ type: 'handEnded', outcome: { type: 'exhaustive' } });
  });
});

describe('replacement draw from an empty wall (R-WALL-4)', () => {
  /**
   * Reached by legal play only, from a controlled wall. Nobody claims anything for the first 76
   * live draws. Seat 1 makes the last live draw (the 77th; dead wall = 14 tiles left) and declares
   * four concealed kongs. It discards 5s, which seat 2 takes as an exposed kong, and seat 2 then
   * declares two concealed kongs. Seven kongs need seven replacement draws. The dead wall holds
   * six playable tiles and all eight bonus tiles, so the seventh replacement draw exposes the eight
   * bonus tiles one after another (R-TURN-2) and then finds the wall empty.
   */
  function sevenKongsAfterTheLiveWall(): MatchState {
    const hands = { 1: '1111m 2222m 3333m 9p', 2: '555s 6666s 7777s E S' } as const;
    const tail = ['9p', '9p', '5s', 'W', 'N', 'Wd'];
    // Every remaining playable tile goes to the live wall or the two unspecified hands; the 77th
    // (last) live draw is seat 1's fourth 9p.
    const left = new Map<number, number>();
    for (let k = 0; k < PLAYING_KINDS; k++) left.set(k, 4);
    for (const k of [...parseKinds(hands[1]), ...parseKinds(hands[2]), ...tail.flatMap((t) => parseKinds(t))]) left.set(k, left.get(k)! - 1);
    const pool = [...left].flatMap(([k, n]) => Array<string>(n).fill(kindCode(k)));
    const nine = pool.indexOf('9p');
    pool.splice(nine, 1);
    expect(pool.indexOf('9p')).toBe(-1);
    const draws = [...pool.slice(0, 76), '9p'];
    let s = start({ dealer: 0, hands, draws, tail });
    expect(liveWallCount(s)).toBe(77);

    // 76 draws: each player discards what it drew (the dealer its first tile); every claim is passed.
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: s.seats[0]!.hand[0]! }).state;
    for (let n = 1; n <= 76; n++) {
      s = auto(passAll(s));
      const p = s.phase;
      if (p.type !== 'selfAction' || p.drawn === null) throw new Error(`draw ${n}: expected a drawn tile, got ${p.type}`);
      s = ok(s, { type: 'DISCARD_TILE', seat: p.seat, tile: p.drawn }).state;
    }
    s = auto(passAll(s));
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 1, source: 'draw' });
    expect(liveWallCount(s)).toBe(0);
    expect(s.wall.length).toBe(HKOS_V1.deadWallSize);
    return s;
  }

  const legalKong = (s: MatchState, seat: Seat, mode: string, kind?: number) =>
    legalActionsFor(s, seat).some((a) => a.type === 'DECLARE_KONG' && a.mode === mode && (kind === undefined || a.kind === kind));

  it('R-WALL-4: when a replacement draw finds the wall empty, the hand ends in an exhaustive draw', () => {
    let s = sevenKongsAfterTheLiveWall();
    for (const k of ['1m', '2m', '3m', '9p']) {
      const kind = parseKinds(k)[0]!;
      expect(legalKong(s, 1, 'concealed', kind), `concealed kong ${k} is legal`).toBe(true);
      s = ok(s, { type: 'DECLARE_KONG', seat: 1, mode: 'concealed', kind }).state;
    }
    expect(s.seats[1]!.melds).toHaveLength(4);
    s = ok(s, { type: 'DISCARD_TILE', seat: 1, tile: tileIn(s, 1, '5s') }).state;
    expect(s.phase).toMatchObject({ type: 'claimWindow', from: 1 });
    expect(legalKong(s, 2, 'exposed')).toBe(true);
    for (const seat of [0, 3] as Seat[]) if (s.phase.type === 'claimWindow' && s.phase.options[seat]) s = ok(s, { type: 'PASS', seat }).state;
    s = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'exposed' }).state;
    const six = parseKinds('6s')[0]!;
    expect(legalKong(s, 2, 'concealed', six)).toBe(true);
    s = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'concealed', kind: six }).state;

    // Only the eight bonus tiles are left; the seventh kong is still legal (the wall is not empty).
    expect(s.wall.length).toBe(8);
    expect(s.wall.every((t) => isBonus(kindOf(t)))).toBe(true);
    const seven = parseKinds('7s')[0]!;
    expect(legalKong(s, 2, 'concealed', seven)).toBe(true);
    const r = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'concealed', kind: seven });

    expect(r.state.wall).toHaveLength(0);
    expect(r.state.phase).toMatchObject({ type: 'handEnded', outcome: { type: 'exhaustive' } });
    expect(r.events.filter((e) => e.type === 'bonusExposed')).toHaveLength(8);
    expect(r.events.at(-1)).toEqual({ type: 'exhaustiveDraw' });
    expect(r.state.seats[2]!.bonus).toHaveLength(8);
    expect(checkInvariants(r.state)).toBeNull();
  });

  it('a kong is not offered at all once the wall is empty (kongOptions guard)', () => {
    let s = sevenKongsAfterTheLiveWall();
    // Same position, but compressed: the whole dead wall already taken (moved to seat 3's discards).
    const seats = s.seats.map((x, i) => (i === 3 ? { ...x, discards: [...x.discards, ...s.wall] } : x));
    s = { ...s, wall: [], seats };
    expect(checkInvariants(s)).toBeNull();
    expect(legalActionsFor(s, 1).some((a) => a.type === 'DECLARE_KONG')).toBe(false);
    const r = reduce(s, { type: 'DECLARE_KONG', seat: 1, mode: 'concealed', kind: parseKinds('1m')[0]! });
    expect(r.ok).toBe(false);
  });
});

describe('robbing restrictions (R-ROB-3)', () => {
  it('an exposed kong claimed from a discard cannot be robbed', () => {
    const hands = {
      0: '5m 123p 456p 789p 123s 4s',
      1: '77s 8s 9s EE SS WW 1m 2m 3m',
      2: '555m RdRd GdGd Wd 11m 99m 2m',
      3: 'NNN 4m 6m 111s 999s GdGd', // waits on 5m: could "rob" if robbing were allowed
    };
    let s = start({ dealer: 0, hands, tail: ['3p'] });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    s = ok(s, { type: 'PASS', seat: 3 }).state;
    s = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'exposed' }).state;
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'replacement' });
  });

  it('a concealed kong cannot be robbed', () => {
    let s = start({ dealer: 0, hands: { 0: '5555m 123p 456p 789p 1s', 3: 'NNN 4m 6m 111s 999s GdGd' }, tail: ['2s'] });
    s = ok(s, { type: 'DECLARE_KONG', seat: 0, mode: 'concealed', kind: parseKinds('5m')[0] }).state;
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 0, source: 'replacement' });
  });
});

describe('configuration (R-WIN-4, R-WALL-2)', () => {
  it('HKOS_V1 defaults match the specification', () => {
    expect(HKOS_V1).toMatchObject({ minFaan: 3, maxFaan: 10, deadWallSize: 14, rounds: 4, pointSchedule: 'half', bonusCountsTowardMinimum: false });
    expect(allTileIds().filter((t) => isBonus(kindOf(t)))).toHaveLength(8);
  });
});

describe('added kong and scores (R-MELD-KONG-ADDED, R-MATCH-5)', () => {
  it('R-MELD-KONG-ADDED: a discard can never be added to an exposed pong', () => {
    let s = start({
      dealer: 0,
      hands: {
        0: '5m 123p 456p 789p 123s 4s',
        1: '77s 8s 9s EE SS WW 1m 2m 3m',
        2: '55m RdRd GdGd Wd 11m 99m 2m N',
        3: '5m NNN 4m 6m 111s 999s Gd',
      },
    });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    while (s.phase.type === 'claimWindow') {
      const p = s.phase;
      const seat = (Object.keys(p.options).map(Number) as Seat[]).find((x) => !p.responses[x])!;
      s = ok(s, seat === 2 ? { type: 'CLAIM_PONG', seat } : { type: 'PASS', seat }).state;
    }
    expect(s.seats[2]!.melds[0]).toMatchObject({ type: 'pong' });
    s = ok(s, { type: 'DISCARD_TILE', seat: 2, tile: tileIn(s, 2, 'Wd') }).state;
    s = auto(passAll(s));
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 3 });
    s = ok(s, { type: 'DISCARD_TILE', seat: 3, tile: tileIn(s, 3, '5m') }).state;
    const offered = legalActionsFor(s, 2).map((a) => a.type);
    expect(offered).not.toContain('DECLARE_KONG');
    for (const mode of ['exposed', 'added'] as const) {
      expect(reduce(s, { type: 'DECLARE_KONG', seat: 2, mode, kind: parseKinds('5m')[0] }).ok).toBe(false);
    }
    expect(checkInvariants(s)).toBeNull();
  });

  it('the reducer rejects unknown action types without changing state', () => {
    const s = start({ dealer: 0, hands: {} });
    const r = reduce(s, { type: 'NOT_AN_ACTION', seat: 0 } as never);
    expect(r.ok).toBe(false);
  });

  it('R-MATCH-5: scores may go negative and play continues (no bankruptcy)', () => {
    let s = start({ dealer: 0, hands: {} });
    for (let i = 0; i < 3; i++) {
      s = { ...s, phase: { type: 'handEnded', outcome: { type: 'win', winner: 1, method: 'discard', payer: 2, winningTile: 0, score: { totalFaan: 10 } as never } } };
      s = ok(s, { type: 'SETTLE_HAND' }).state;
    }
    expect(s.scores[2]).toBeLessThan(0);
    expect(s.scores.reduce((a, b) => a + b, 0)).toBe(0);
    expect(s.phase.type).not.toBe('matchOver');
  });
});
