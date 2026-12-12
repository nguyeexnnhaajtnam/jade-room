/**
 * Client-side integration of the authoritative engine: logical → visual seat mapping,
 * the table model built from a real PlayerView, hidden information in the model, and
 * event → animation cues (spec §12 "3D integration").
 */
import { describe, expect, it } from 'vitest';
import { createMatch, projectEvent, projectState, reduce, type GameAction, type MatchState } from '@jade/game-engine';
import { HKOS_V1, TILE_COUNT, kindOf } from '@jade/rules-hkos';
import { seededRng, shuffled, type Seat } from '@jade/shared';
import { cuesFor } from '../net/director';
import { buildLineup, viewerSeat } from '../net/lineup';
import { finalRanking } from '../net/ranking';
import { EMPTY_TABLE, toLogical, toTableModel, toVisual } from '../net/tableModel';
import { faceInfo } from '../mahjong/tileFaces';
import type { RoomView } from '@jade/game-protocol';

function run(state: MatchState, a: GameAction) {
  const r = reduce(state, a);
  if (!r.ok) throw new Error(r.error.message);
  return r;
}

function started(dealer: Seat, seed = 5) {
  const s0 = createMatch({ type: 'CREATE_MATCH', matchId: 'm', config: HKOS_V1, initialDealer: dealer });
  const wall = shuffled(
    Array.from({ length: TILE_COUNT }, (_, i) => i),
    seededRng(seed),
  );
  return run(s0, { type: 'START_HAND', wallOrder: wall });
}

describe('seat mapping', () => {
  it('puts every viewer at visual seat 0 with turn order running 0→1→2→3', () => {
    for (const viewer of [0, 1, 2, 3]) {
      expect(toVisual(viewer, viewer)).toBe(0);
      expect(toVisual((viewer + 1) % 4, viewer)).toBe(1); // next player = on the right
      for (const s of [0, 1, 2, 3]) expect(toLogical(toVisual(s, viewer), viewer)).toBe(s);
    }
  });

  it('lineup places each player\'s chosen character at their visual seat', () => {
    const seats = (['boss', 'lady', 'uncle', 'youngster'] as const).map((character, seat) => ({
      seat,
      playerId: `p${seat}`,
      name: `P${seat}`,
      character,
      ready: true,
      connected: true,
      away: false,
    }));
    const room: RoomView = {
      code: 'ABCDEF',
      hostPlayerId: 'p0',
      status: 'playing',
      settings: { claimTimeoutMs: 15000, turnTimeoutMs: 30000, disconnectGraceMs: 60000, nextHandDelayMs: 10000, rounds: 1 },
      seats,
      unseated: [],
      matchId: 'm',
      you: { playerId: 'p2', seat: 2 },
    };
    const lineup = buildLineup(room, viewerSeat(room, 2));
    expect(lineup[0]).toMatchObject({ logical: 2, name: 'P2', isYou: true });
    expect(lineup[0]!.character).toMatchObject({ id: 'uncle', seat: 0, seatOffsetX: -0.08 });
    expect(lineup[1]!.character).toMatchObject({ id: 'youngster', seat: 1, seatOffsetX: 0 });
    expect(lineup[3]!.character).toMatchObject({ id: 'lady', seat: 3 });
  });
});

describe('table model from a real PlayerView', () => {
  it('shows only the viewer\'s own tile faces and keeps tile counts consistent', () => {
    const { state } = started(2);
    for (const viewer of [0, 1, 2, 3] as Seat[]) {
      const m = toTableModel(projectState(state, viewer));
      expect(m.viewer).toBe(viewer);
      expect(m.hands[0]!.every((t) => t.kind !== null)).toBe(true);
      for (const v of [1, 2, 3]) expect(m.hands[v]!.every((t) => t.kind === null && t.id < 0)).toBe(true);
      expect(m.dealerSeat).toBe(toVisual(2, viewer));
      expect(m.seatWinds[m.dealerSeat]).toBe(0);
      const inHands = m.hands.reduce((n, h) => n + h.length, 0);
      const bonus = m.bonus.reduce((n, b) => n + b.length, 0);
      expect(inHands + bonus + (TILE_COUNT - m.wallHeadTaken - m.wallTailTaken)).toBe(TILE_COUNT);
      expect(m.wallTailTaken).toBe(bonus); // one replacement draw per exposed bonus tile
    }
  });

  it('sorts the own hand by kind with the drawn tile last; mirrors the discard to every viewer', () => {
    let { state } = started(0, 9);
    const hand = state.seats[0]!.hand;
    state = run(state, { type: 'DISCARD_TILE', seat: 0, tile: hand[0]! }).state;
    for (const viewer of [0, 1, 2, 3] as Seat[]) {
      const m = toTableModel(projectState(state, viewer));
      expect(m.discards[toVisual(0, viewer)]!.map((t) => t.id)).toEqual([hand[0]]);
      // Claim window: the discarder is highlighted; otherwise play has moved to the next seat.
      expect(m.activeSeat).toBe(toVisual(state.phase.type === 'claimWindow' ? 0 : 1, viewer));
    }
    // Advance to seat 1's draw and check its own view.
    while (state.phase.type === 'claimWindow') state = run(state, { type: 'RESOLVE_CLAIMS' }).state;
    if (state.phase.type === 'awaitingDraw') state = run(state, { type: 'DRAW_TILE', seat: state.phase.seat }).state;
    const p = state.phase;
    if (p.type !== 'selfAction') throw new Error('expected self action');
    const m = toTableModel(projectState(state, p.seat));
    const own = m.hands[0]!;
    expect(own.at(-1)!.id).toBe(p.drawn);
    expect(m.drawnTileId).toBe(p.drawn);
    const rest = own.slice(0, -1).map((t) => t.kind!);
    expect(rest).toEqual([...rest].sort((a, b) => a - b));
    // Other viewers see the drawn tile separated but face down.
    const other = toTableModel(projectState(state, ((p.seat + 1) % 4) as Seat));
    expect(other.drawnSeat).toBe(3);
    expect(other.hands[3]!.every((t) => t.kind === null)).toBe(true);
  });

  it('an empty table shows a full wall and no hands (menu backdrop)', () => {
    expect(toTableModel(null)).toBe(EMPTY_TABLE);
    expect(EMPTY_TABLE.wallHeadTaken + EMPTY_TABLE.wallTailTaken).toBe(0);
  });
});

describe('event → animation cues', () => {
  it('maps accepted events to clips on visual seats; private draws stay private', () => {
    const { state, events } = started(1);
    const viewer = 3 as Seat;
    const cues = cuesFor(
      events.map((e) => projectEvent(e, viewer)),
      viewer,
    );
    expect(cues.filter((c) => c.type === 'animate' && c.clip === 'lookAtTiles')).toEqual([{ type: 'animate', seat: 0, clip: 'lookAtTiles' }]);
    const r = run(state, { type: 'DISCARD_TILE', seat: 1, tile: state.seats[1]!.hand[0]! });
    const c2 = cuesFor(
      r.events.map((e) => projectEvent(e, viewer)),
      viewer,
    );
    expect(c2).toContainEqual({ type: 'animate', seat: toVisual(1, viewer), clip: 'discard' });
    expect(c2).toContainEqual({ type: 'discarded', seat: toVisual(1, viewer), tileId: state.seats[1]!.hand[0] });
    for (const e of r.events.map((x) => projectEvent(x, viewer))) if (e.type === 'tileDrawn' && e.seat !== viewer) expect(e.tile).toBeNull();
  });

  it('produces no cues for an empty event list (snapshots never replay animations)', () => {
    expect(cuesFor([], 0)).toEqual([]);
  });
});

describe('tile faces', () => {
  it('names all 42 kinds in the rules-hkos encoding', () => {
    expect(faceInfo(0).name).toBe('1 Characters');
    expect(faceInfo(9).name).toBe('1 Dots');
    expect(faceInfo(18).name).toBe('1 Bamboo');
    expect(faceInfo(27).chinese).toBe('東風');
    expect(faceInfo(31).name).toBe('Red Dragon');
    expect(faceInfo(34).suit).toBe('flowers');
    expect(faceInfo(41).name).toBe('Season 4 · Winter');
    expect(faceInfo(kindOf(143)).suit).toBe('seasons');
    expect(() => faceInfo(42)).toThrow();
  });
});

describe('match ranking (R-MATCH-4)', () => {
  it('orders by points, breaking ties by seat order from the initial dealer', () => {
    expect(finalRanking([10, -20, 10, 0], 0)).toEqual([0, 2, 3, 1]);
    expect(finalRanking([10, -20, 10, 0], 1)).toEqual([2, 0, 3, 1]);
    expect(finalRanking([0, 0, 0, 0], 3)).toEqual([3, 0, 1, 2]);
  });
});
