/** Domain engine tests. Rule ids refer to docs/ruleset.md. */
import { describe, expect, it } from 'vitest';
import { HKOS_V1, isBonus, kindOf, parseKinds, type RulesetConfig } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';
import { checkInvariants, legalActionsFor, liveWallCount, projectEvent, projectState, reduce, timeoutAction, type MatchState } from '../src';
import { auto, buildWall, fail, ok, start, tileIn } from './helpers';

/** Every eligible seat passes. */
function passAll(state: MatchState): MatchState {
  let s = state;
  while (s.phase.type === 'claimWindow') {
    const p = s.phase;
    const seat = (Object.keys(p.options).map(Number) as Seat[]).find((x) => !p.responses[x])!;
    s = ok(s, { type: 'PASS', seat }).state;
  }
  return s;
}

// Shared hands for the 5m discard scenarios (dealer = seat 0).
const CLAIM_HANDS = {
  0: '5m 123p 456p 789p 123s 4s',
  1: '4m 6m 77s 8s 9s EE SS WW N',
  2: '55m RdRd GdGd Wd 11m 99m 2m 3m',
  3: '66s 55s 4s 3s 2s 1s 98765p',
} as const;

describe('dealing (R-DEAL, R-WALL)', () => {
  it('deals 14 to the dealer and 13 to the others, leaving 77 live tiles', () => {
    const s = start({ dealer: 2, hands: {} });
    expect(s.seats.map((x) => x.hand.length + x.bonus.length)).toEqual([13, 13, 14, 13]);
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'deal' });
    expect(liveWallCount(s)).toBe(144 - 53 - 14);
    expect(checkInvariants(s)).toBeNull();
  });
  it('R-DEAL-2: replaces bonus tiles dealt into a hand from the tail', () => {
    const s = start({ dealer: 0, hands: { 1: 'F1 4m 6m 77s 8s 9s EE SS WW' }, tail: ['3p'] });
    expect(s.seats[1]!.bonus.map(kindOf)).toEqual(parseKinds('F1'));
    expect(s.seats[1]!.hand.some((t) => isBonus(kindOf(t)))).toBe(false);
    expect(s.seats[1]!.hand.map(kindOf)).toContain(parseKinds('3p')[0]);
  });
  it('rejects a wall that is not a permutation of all 144 tiles', () => {
    const m = start({ dealer: 0, hands: {} });
    void m;
    const wall = buildWall({ dealer: 0, hands: {} });
    wall[5] = wall[6]!;
    const r = reduce({ ...start({ dealer: 0, hands: {} }), phase: { type: 'awaitingHandStart' } }, { type: 'START_HAND', wallOrder: wall });
    expect(r.ok).toBe(false);
  });
});

describe('turns, chow and pong (R-TURN, R-MELD, R-CLAIM)', () => {
  const base = () => start({ dealer: 0, hands: CLAIM_HANDS });

  it('only the next player may chow; any player may pong', () => {
    const s = ok(base(), { type: 'DISCARD_TILE', seat: 0, tile: tileIn(base(), 0, '5m') }).state;
    expect(s.phase.type).toBe('claimWindow');
    expect(legalActionsFor(s, 1).map((a) => a.type)).toEqual(['CLAIM_CHOW', 'PASS']);
    expect(legalActionsFor(s, 2).map((a) => a.type)).toEqual(['CLAIM_PONG', 'PASS']);
    expect(legalActionsFor(s, 3)).toEqual([]);
    fail(s, { type: 'CLAIM_CHOW', seat: 2, tiles: [tileIn(s, 2, '2m'), tileIn(s, 2, '3m')] }, 'NOT_ELIGIBLE');
    fail(s, { type: 'CLAIM_PONG', seat: 3 }, 'NOT_ELIGIBLE');
    fail(s, { type: 'CLAIM_CHOW', seat: 1, tiles: [tileIn(s, 1, '7s'), tileIn(s, 1, '8s')] }, 'NOT_ELIGIBLE');
    fail(s, { type: 'DISCARD_TILE', seat: 1, tile: tileIn(s, 1, '7s') }, 'WRONG_PHASE');
  });

  it('pong beats chow regardless of response order (R-CLAIM-3)', () => {
    for (const order of ['chowFirst', 'pongFirst'] as const) {
      let s = base();
      s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
      const chow = { type: 'CLAIM_CHOW' as const, seat: 1 as Seat, tiles: [tileIn(s, 1, '4m'), tileIn(s, 1, '6m')] as [number, number] };
      const pong = { type: 'CLAIM_PONG' as const, seat: 2 as Seat };
      s = ok(s, order === 'chowFirst' ? chow : pong).state;
      expect(s.phase.type).toBe('claimWindow'); // waits for every eligible seat
      s = ok(s, order === 'chowFirst' ? pong : chow).state;
      expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'claim' });
      expect(s.seats[2]!.melds).toHaveLength(1);
      expect(s.seats[2]!.melds[0]).toMatchObject({ type: 'pong', claimedFrom: 0 });
      expect(s.seats[0]!.discards).toHaveLength(0);
      // R-TURN-4: after a claim only a discard is allowed.
      expect(legalActionsFor(s, 2).map((a) => a.type)).toEqual(['DISCARD_TILE']);
    }
  });

  it('chow is taken when the pong player passes; play continues from the claimer', () => {
    let s = base();
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    s = ok(s, { type: 'PASS', seat: 2 }).state;
    s = ok(s, { type: 'CLAIM_CHOW', seat: 1, tiles: [tileIn(s, 1, '4m'), tileIn(s, 1, '6m')] }).state;
    expect(s.seats[1]!.melds[0]).toMatchObject({ type: 'chow', kind: parseKinds('4m')[0] });
    s = ok(s, { type: 'DISCARD_TILE', seat: 1, tile: tileIn(s, 1, 'N') }).state;
    s = auto(passAll(s));
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'draw' });
  });

  it('rejects duplicate responses, out-of-turn and forged tiles', () => {
    let s = base();
    fail(s, { type: 'DISCARD_TILE', seat: 1, tile: tileIn(s, 1, 'N') }, 'NOT_YOUR_TURN');
    fail(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 1, 'N') }, 'ILLEGAL_TILE');
    fail(s, { type: 'DISCARD_TILE', seat: 0, tile: 999 }, 'ILLEGAL_TILE');
    fail(s, { type: 'DRAW_TILE', seat: 0 }, 'WRONG_PHASE');
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    s = ok(s, { type: 'PASS', seat: 2 }).state;
    fail(s, { type: 'CLAIM_PONG', seat: 2 }, 'ALREADY_RESPONDED');
  });

  it('RESOLVE_CLAIMS treats missing responses as passes (timeouts)', () => {
    let s = base();
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    s = ok(s, { type: 'CLAIM_CHOW', seat: 1, tiles: [tileIn(s, 1, '4m'), tileIn(s, 1, '6m')] }).state;
    expect(timeoutAction(s)).toEqual({ type: 'RESOLVE_CLAIMS' });
    s = ok(s, { type: 'RESOLVE_CLAIMS' }).state;
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 1, source: 'claim' });
  });
});

describe('winning claims (R-CLAIM-4, R-WIN, L-EARTHLY)', () => {
  const winner = '111m 234m 567m 999m Rd';
  const hands = (s2: string, s3: string) => ({ 0: 'Rd 2s3s4s5s6s7s8s9s ESWN Gd', 1: winner, 2: s2, 3: s3 });

  it('multiple win claims: the first claimant after the discarder wins, in any arrival order', () => {
    const h = hands('GdGd 1s 3s 5s 7s 9s 2m 4m 6m 8m W N', '111p 234p 567p 999p Rd');
    for (const first of [1, 3] as Seat[]) {
      let s = start({ dealer: 0, hands: h });
      s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, 'Rd') }).state;
      s = ok(s, { type: 'CLAIM_WIN', seat: first }).state;
      const { state, events } = ok(s, { type: 'CLAIM_WIN', seat: first === 1 ? 3 : 1 });
      expect(state.phase).toMatchObject({ type: 'handEnded', outcome: { type: 'win', winner: 1, payer: 0, method: 'discard' } });
      expect(events.some((e) => e.type === 'handWon')).toBe(true);
    }
  });

  it("win beats pong; winning on the dealer's uninterrupted first discard is an Earthly Hand", () => {
    const h = hands('RdRd 1s 3s 5s 7s 9s 1p 3p 5p 7p 9p E', '2p 4p 6p 8p 2s 4s 6s 8s 3m 5m 7m S S');
    let s = start({ dealer: 0, hands: h });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, 'Rd') }).state;
    s = ok(s, { type: 'CLAIM_PONG', seat: 2 }).state;
    s = ok(s, { type: 'CLAIM_WIN', seat: 1 }).state;
    const p = s.phase;
    expect(p.type).toBe('handEnded');
    if (p.type !== 'handEnded' || p.outcome.type !== 'win') throw new Error('expected win');
    expect(p.outcome.score.patterns.map((x) => x.id)).toContain('L-EARTHLY');
    s = ok(s, { type: 'SETTLE_HAND' }).state;
    expect(s.scores).toEqual([-128, 128, 0, 0]);
    expect(s.dealer).toBe(1); // R-MATCH-2
  });

  it('self-drawn win: each opponent pays half (R-PAY-2)', () => {
    let s = start({ dealer: 0, hands: { 0: 'Rd 2s3s4s5s6s7s8s9s ESWN Gd', 1: winner }, draws: ['Rd'] });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, 'E') }).state;
    s = auto(passAll(s));
    expect(legalActionsFor(s, 1)[0]).toMatchObject({ type: 'CLAIM_WIN', selfDraw: true, faan: 6 });
    s = ok(s, { type: 'CLAIM_WIN', seat: 1 }).state;
    s = ok(s, { type: 'SETTLE_HAND' }).state;
    expect(s.scores).toEqual([-16, 48, -16, -16]);
  });

  it('R-WIN-4: a hand below the minimum faan is never offered a win', () => {
    // Seat 1 waits on 5s with a common hand: 1 (common) + 1 (concealed) = 2 < 3 off a later discard.
    let s = start({ dealer: 0, hands: { 0: 'Rd 2s3s4s6s7s8s9s ESWN Gd 1p', 1: '123m 456m 789p 234s 5s' }, draws: ['Rd', 'Gd', 'Wd', '5s'] });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, 'E') }).state;
    for (let i = 0; i < 4; i++) {
      s = auto(passAll(s));
      const p = s.phase;
      if (p.type !== 'selfAction') throw new Error('expected self action');
      s = ok(s, { type: 'DISCARD_TILE', seat: p.seat, tile: p.drawn! }).state;
    }
    // Seat 0 just discarded 5s; seat 1 must not have a win option.
    if (s.phase.type === 'claimWindow') expect(legalActionsFor(s, 1).map((a) => a.type)).not.toContain('CLAIM_WIN');
  });
});

describe('kongs and robbing (R-MELD-KONG-*, R-ROB)', () => {
  it('exposed kong from a discard draws a replacement from the tail', () => {
    let s = start({ dealer: 0, hands: { ...CLAIM_HANDS, 1: '77s 8s 9s EE SS WW 1m 2m 3m', 2: '555m RdRd GdGd Wd 11m 99m 2m' }, tail: ['3p'] });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    expect(legalActionsFor(s, 2).map((a) => a.type)).toEqual(['DECLARE_KONG', 'CLAIM_PONG', 'PASS']);
    s = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'exposed' }).state;
    expect(s.seats[2]!.melds[0]).toMatchObject({ type: 'kong', concealed: false, claimedFrom: 0 });
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'replacement', kongChain: 1 });
    expect(s.seats[2]!.hand.map(kindOf)).toContain(parseKinds('3p')[0]);
  });

  it('concealed kong is hidden from opponents until the hand ends', () => {
    let s = start({ dealer: 0, hands: { 0: '5555m 123p 456p 789p 1s' }, tail: ['2s'] });
    const r = ok(s, { type: 'DECLARE_KONG', seat: 0, mode: 'concealed', kind: parseKinds('5m')[0] });
    s = r.state;
    expect(s.seats[0]!.melds[0]).toMatchObject({ type: 'kong', concealed: true });
    expect(projectState(s, 1).seats[0]!.melds[0]).toEqual({ type: 'kong', kind: null, tiles: null, concealed: true, claimedFrom: null });
    expect(projectState(s, 0).seats[0]!.melds[0]!.kind).toBe(parseKinds('5m')[0]);
    const ev = r.events.find((e) => e.type === 'kongDeclared')!;
    expect(projectEvent(ev, 2)).toMatchObject({ meld: { kind: null, tiles: null } });
    const drawn = r.events.find((e) => e.type === 'tileDrawn')!;
    expect(projectEvent(drawn, 2)).toMatchObject({ tile: null });
    expect(projectEvent(drawn, 0)).not.toMatchObject({ tile: null });
  });

  /** Seat 2 pongs 5m, later draws the 4th 5m; seat 3 waits on 5m. */
  function addedKongSetup() {
    const hands = {
      0: '5m 123p 456p 789p 123s 4s',
      1: '77s 8s 9s EE SS WW 1m 2m 3m',
      2: '55m RdRd GdGd Wd 11m 99m 2m 3m',
      3: 'NNN 4m 6m 111s 999s GdGd',
    };
    let s = start({ dealer: 0, hands, draws: ['3p', '6p', '7p', '5m'], tail: ['8p'] });
    s = ok(s, { type: 'DISCARD_TILE', seat: 0, tile: tileIn(s, 0, '5m') }).state;
    s = ok(s, { type: 'PASS', seat: 3 }).state; // seat 3 could take an Earthly Hand here; it passes
    s = ok(s, { type: 'CLAIM_PONG', seat: 2 }).state;
    s = ok(s, { type: 'DISCARD_TILE', seat: 2, tile: tileIn(s, 2, 'Wd') }).state;
    for (let i = 0; i < 3; i++) {
      s = auto(passAll(s));
      const p = s.phase;
      if (p.type !== 'selfAction') throw new Error(`expected self action, got ${p.type}`);
      s = ok(s, { type: 'DISCARD_TILE', seat: p.seat, tile: p.drawn! }).state;
    }
    s = auto(passAll(s));
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2 });
    return s;
  }

  it('added kong can be robbed; the declarer pays as discarder', () => {
    let s = addedKongSetup();
    expect(legalActionsFor(s, 2)).toContainEqual({ type: 'DECLARE_KONG', mode: 'added', kind: parseKinds('5m')[0] });
    s = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'added', kind: parseKinds('5m')[0] }).state;
    expect(s.phase).toMatchObject({ type: 'claimWindow', reason: 'robKong', from: 2 });
    expect(legalActionsFor(s, 3).map((a) => a.type)).toEqual(['CLAIM_WIN', 'PASS']);
    s = ok(s, { type: 'CLAIM_WIN', seat: 3 }).state;
    const p = s.phase;
    if (p.type !== 'handEnded' || p.outcome.type !== 'win') throw new Error('expected win');
    expect(p.outcome).toMatchObject({ method: 'robKong', payer: 2, winner: 3 });
    expect(p.outcome.score.patterns.map((x) => x.id)).toEqual(expect.arrayContaining(['W-ROB-KONG', 'H-SEAT-WIND']));
    expect(s.seats[2]!.melds[0]!.type).toBe('pong'); // R-ROB-2
    s = ok(s, { type: 'SETTLE_HAND' }).state;
    expect(s.scores).toEqual([0, 0, -16, 16]);
  });

  it('added kong completes with a replacement draw when nobody robs', () => {
    let s = addedKongSetup();
    s = ok(s, { type: 'DECLARE_KONG', seat: 2, mode: 'added', kind: parseKinds('5m')[0] }).state;
    s = ok(s, { type: 'PASS', seat: 3 }).state;
    expect(s.seats[2]!.melds[0]!.type).toBe('kong');
    expect(s.phase).toMatchObject({ type: 'selfAction', seat: 2, source: 'replacement', kongChain: 1 });
  });
});

/** Plays automatically: wins when possible, otherwise passes / discards the drawn tile. */
function playHand(state: MatchState, maxSteps = 2000): MatchState {
  let s = state;
  for (let i = 0; i < maxSteps; i++) {
    const p = s.phase;
    if (p.type === 'handEnded' || p.type === 'handSettled' || p.type === 'matchOver') return s;
    if (p.type === 'awaitingDraw') s = ok(s, { type: 'DRAW_TILE', seat: p.seat }).state;
    else if (p.type === 'claimWindow') {
      const seat = (Object.keys(p.options).map(Number) as Seat[]).find((x) => !p.responses[x])!;
      const win = legalActionsFor(s, seat).some((a) => a.type === 'CLAIM_WIN');
      s = ok(s, win ? { type: 'CLAIM_WIN', seat } : { type: 'PASS', seat }).state;
    } else if (p.type === 'selfAction') {
      if (legalActionsFor(s, p.seat).some((a) => a.type === 'CLAIM_WIN')) s = ok(s, { type: 'CLAIM_WIN', seat: p.seat }).state;
      else s = ok(s, timeoutAction(s)!).state;
    } else throw new Error(`unexpected ${p.type}`);
  }
  throw new Error('hand did not finish');
}

describe('hand end, settlement and match progression (R-WALL-3, R-MATCH)', () => {
  it('exhaustive draw leaves the dead wall, pays nothing and keeps the dealer', () => {
    let s = playHand(start({ dealer: 1, hands: { 0: '19m 19p 19s ESW RdGd 2m 4m' }, seed: 3 }));
    // seed chosen so that nobody reaches a legal win
    if (s.phase.type === 'handEnded' && s.phase.outcome.type === 'exhaustive') {
      expect(liveWallCount(s)).toBe(0);
      expect(s.wall.length).toBeLessThanOrEqual(HKOS_V1.deadWallSize);
      s = ok(s, { type: 'SETTLE_HAND' }).state;
      expect(s.scores).toEqual([0, 0, 0, 0]);
      expect(s.dealer).toBe(1);
      expect(s.phase.type).toBe('handSettled');
    } else {
      throw new Error('seed produced a win; pick another seed');
    }
  });

  it('dealer stays on a dealer win (Heavenly Hand) and the match ends after the configured rounds', () => {
    const cfg: RulesetConfig = { ...HKOS_V1, rounds: 1 };
    let s = start({ dealer: 3, hands: { 3: '123m 456m 789p 234s 55s' } }, cfg);
    expect(legalActionsFor(s, 3)[0]).toMatchObject({ type: 'CLAIM_WIN', faan: 10 });
    s = ok(s, { type: 'CLAIM_WIN', seat: 3 }).state;
    s = ok(s, { type: 'SETTLE_HAND' }).state;
    expect(s.dealer).toBe(3);
    expect(s.scores).toEqual([-64, -64, -64, 192]);
    // Four hands where the seat after the dealer wins by self-draw: dealership goes round once.
    for (let hand = 0; hand < 4; hand++) {
      const d = s.dealer;
      const w = ((d + 1) % 4) as Seat;
      const wall = buildWall({ dealer: d, hands: { [d]: 'Rd 2s3s4s5s6s7s8s9s ESWN Gd', [w]: '111m 234m 567m 999m Rd' }, draws: ['Rd'], seed: hand + 11 });
      s = ok(s, { type: 'START_NEXT_HAND', wallOrder: wall }).state;
      s = ok(s, { type: 'DISCARD_TILE', seat: d, tile: tileIn(s, d, 'E') }).state;
      s = playHand(s);
      const p = s.phase;
      if (p.type !== 'handEnded' || p.outcome.type !== 'win') throw new Error('expected a win');
      expect(p.outcome.winner).toBe(w);
      s = ok(s, { type: 'SETTLE_HAND' }).state;
      expect(s.dealer).toBe(w);
    }
    expect(s.phase.type).toBe('matchOver');
    expect(s.prevailingWind).toBe(1);
    expect(s.history).toHaveLength(5);
    expect(s.scores.reduce((a, b) => a + b, 0)).toBe(0);
    fail(s, { type: 'START_NEXT_HAND', wallOrder: buildWall({ dealer: 0, hands: {} }) }, 'MATCH_OVER');
  });

  it('prevailing wind advances only when the dealership returns to the initial dealer', () => {
    let s = start({ dealer: 2, hands: {} });
    expect(s.prevailingWind).toBe(0);
    for (const expected of [3, 0, 1, 2]) {
      s = { ...s, phase: { type: 'handEnded', outcome: { type: 'win', winner: ((s.dealer + 1) % 4) as Seat, method: 'selfDraw', payer: null, winningTile: 0, score: { totalFaan: 3 } as never } } };
      s = ok(s, { type: 'SETTLE_HAND' }).state;
      expect(s.dealer).toBe(expected);
      expect(s.prevailingWind).toBe(expected === 2 ? 1 : 0);
    }
  });
});
