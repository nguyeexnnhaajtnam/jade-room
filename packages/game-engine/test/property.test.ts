/**
 * Property-based tests: random legal play from random walls. The reducer itself
 * throws on any invariant violation (tile conservation, hand sizes, zero-sum).
 */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { HKOS_V1, allTileIds, isBonus, kindOf } from '@jade/rules-hkos';
import { seededRng, shuffled, type Seat } from '@jade/shared';
import { createMatch, legalActionsFor, projectEvent, projectState, reduce, type GameAction, type GameEvent, type LegalAction, type MatchState } from '../src';

function toAction(seat: Seat, a: LegalAction, pick: number): GameAction {
  switch (a.type) {
    case 'DISCARD_TILE':
      return { type: 'DISCARD_TILE', seat, tile: a.tiles[pick % a.tiles.length]! };
    case 'CLAIM_WIN':
      return { type: 'CLAIM_WIN', seat };
    case 'DECLARE_KONG':
      return { type: 'DECLARE_KONG', seat, mode: a.mode, kind: a.kind };
    case 'CLAIM_PONG':
      return { type: 'CLAIM_PONG', seat };
    case 'CLAIM_CHOW':
      return { type: 'CLAIM_CHOW', seat, tiles: a.tiles };
    case 'PASS':
      return { type: 'PASS', seat };
  }
}

/** Asserts a projected view exposes nothing private about other seats. */
function assertNoLeak(state: MatchState, viewer: Seat, events: readonly GameEvent[]) {
  const v = projectState(state, viewer);
  const ended = ['handEnded', 'handSettled', 'matchOver'].includes(state.phase.type);
  for (const sv of v.seats) {
    if (sv.seat === viewer) {
      expect(sv.hand?.slice().sort()).toEqual(state.seats[viewer]!.hand.slice().sort());
      continue;
    }
    if (!ended) expect(sv.hand).toBeNull();
    for (const m of sv.melds) if (m.concealed && !ended) expect(m.tiles).toBeNull();
  }
  if (v.phase.type === 'selfAction' && v.phase.seat !== viewer) expect(v.phase.drawn).toBeNull();
  // Legal actions only ever mention the viewer's own tiles.
  const own = new Set(state.seats[viewer]!.hand);
  for (const a of v.legal) {
    if (a.type === 'DISCARD_TILE') for (const t of a.tiles) expect(own.has(t)).toBe(true);
    if (a.type === 'CLAIM_CHOW') for (const t of a.tiles) expect(own.has(t)).toBe(true);
  }
  const json = JSON.stringify(v);
  expect(json).not.toContain('"wall"');
  expect(json).not.toContain('"options"');
  for (const e of events) {
    const pe = projectEvent(e, viewer);
    if (pe.type === 'tileDrawn' && pe.seat !== viewer) expect(pe.tile).toBeNull();
    if (pe.type === 'kongDeclared' && pe.seat !== viewer && pe.meld.concealed) expect(pe.meld.tiles).toBeNull();
    expect(JSON.stringify(pe)).not.toContain('eligible');
  }
}

function randomPlay(seed: number, choices: number[], hands: number) {
  const rng = seededRng(seed);
  let s = createMatch({ type: 'CREATE_MATCH', matchId: `p${seed}`, config: HKOS_V1, initialDealer: rng.int(4) as Seat });
  let r = reduce(s, { type: 'START_HAND', wallOrder: shuffled(allTileIds(), rng) });
  if (!r.ok) throw new Error(r.error.message);
  s = r.state;
  let c = 0;
  let played = 1;
  for (let step = 0; step < 4000; step++) {
    const p = s.phase;
    let action: GameAction;
    if (p.type === 'matchOver') break;
    if (p.type === 'awaitingDraw') action = { type: 'DRAW_TILE', seat: p.seat };
    else if (p.type === 'handEnded') action = { type: 'SETTLE_HAND' };
    else if (p.type === 'handSettled') {
      if (played >= hands) break;
      played++;
      action = { type: 'START_NEXT_HAND', wallOrder: shuffled(allTileIds(), rng) };
    } else {
      // Pick a seat that must decide, then one of its legal actions.
      const seats = ([0, 1, 2, 3] as Seat[]).filter((x) => legalActionsFor(s, x).length > 0);
      const seat = seats[(choices[c++ % choices.length] ?? 0) % seats.length]!;
      const legal = legalActionsFor(s, seat);
      const pick = choices[c++ % choices.length] ?? 0;
      // Prefer winning sometimes so hands finish with wins too.
      const a = legal.find((x) => x.type === 'CLAIM_WIN' && pick % 2 === 0) ?? legal[pick % legal.length]!;
      action = toAction(seat, a, choices[c++ % choices.length] ?? 0);
    }
    const res = reduce(s, action);
    if (!res.ok) throw new Error(`legal action rejected: ${JSON.stringify(action)} ${res.error.code} ${res.error.message}`);
    expect(res.state.version).toBe(s.version + 1);
    for (const viewer of [0, 1, 2, 3] as Seat[]) assertNoLeak(res.state, viewer, res.events);
    expect(res.state.scores.reduce((a, b) => a + b, 0)).toBe(0);
    s = res.state;
  }
  return s;
}

describe('property: random legal play', () => {
  it('never violates tile conservation, never leaks hidden tiles, versions increase', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1e9 }), fc.array(fc.nat(1000), { minLength: 8, maxLength: 64 }), (seed, choices) => {
        const s = randomPlay(seed, choices, 2);
        expect(['handSettled', 'matchOver', 'selfAction', 'claimWindow', 'awaitingDraw', 'handEnded']).toContain(s.phase.type);
      }),
      { numRuns: 25 },
    );
  }, 120_000);

  it('illegal random actions are always rejected without changing state', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 1e9 }), fc.integer({ min: 0, max: 3 }), fc.integer({ min: -5, max: 200 }), (seed, seat, tile) => {
        const rng = seededRng(seed);
        const s0 = createMatch({ type: 'CREATE_MATCH', matchId: 'x', config: HKOS_V1, initialDealer: 0 });
        const r = reduce(s0, { type: 'START_HAND', wallOrder: shuffled(allTileIds(), rng) });
        if (!r.ok) throw new Error('deal failed');
        const s = r.state;
        const attempt = reduce(s, { type: 'DISCARD_TILE', seat: seat as Seat, tile });
        const legal = seat === 0 && s.seats[0]!.hand.includes(tile);
        expect(attempt.ok).toBe(legal);
        // The input state is never mutated.
        expect(s.version).toBe(2);
      }),
      { numRuns: 200 },
    );
  });

  it('bonus tiles drawn during play are exposed and replaced (R-TURN-2)', () => {
    let found = false;
    for (let seed = 1; seed < 60 && !found; seed++) {
      const rng = seededRng(seed);
      let s = createMatch({ type: 'CREATE_MATCH', matchId: 'b', config: HKOS_V1, initialDealer: 0 });
      const r0 = reduce(s, { type: 'START_HAND', wallOrder: shuffled(allTileIds(), rng) });
      if (!r0.ok) throw new Error('deal');
      s = r0.state;
      for (let i = 0; i < 300 && !found; i++) {
        const p = s.phase;
        let a: GameAction;
        if (p.type === 'awaitingDraw') a = { type: 'DRAW_TILE', seat: p.seat };
        else if (p.type === 'claimWindow') a = { type: 'PASS', seat: (Object.keys(p.options).map(Number) as Seat[]).find((x) => !p.responses[x])! };
        else if (p.type === 'selfAction') a = { type: 'DISCARD_TILE', seat: p.seat, tile: p.drawn ?? s.seats[p.seat]!.hand[0]! };
        else break;
        const r = reduce(s, a);
        if (!r.ok) throw new Error(r.error.message);
        if (a.type === 'DRAW_TILE' && r.events.some((e) => e.type === 'bonusExposed')) {
          found = true;
          const seat = a.seat;
          expect(r.state.seats[seat]!.hand.every((t) => !isBonus(kindOf(t)))).toBe(true);
          expect(r.events.filter((e) => e.type === 'tileDrawn' && e.replacement).length).toBeGreaterThan(0);
        }
        s = r.state;
      }
    }
    expect(found).toBe(true);
  });
});
