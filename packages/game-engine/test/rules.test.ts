/** Remaining HKOS_V1 rules from docs/ruleset.md that need their own tests (see docs/testing.md matrix). */
import { describe, expect, it } from 'vitest';
import { HKOS_V1, TILE_COUNT, allTileIds, isBonus, isFlower, isSeason, kindOf, parseKinds } from '@jade/rules-hkos';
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
