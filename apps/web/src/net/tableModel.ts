/**
 * Server PlayerView → what the 3D table shows, in *visual* seats.
 *
 * Visual seat 0 is always the local player (over-the-shoulder camera), then 1 = right,
 * 2 = opposite, 3 = left, matching turn order. Logical seats come from the server;
 * `toVisual`/`toLogical` are the only place the two are converted.
 *
 * Pure and framework-free: unit tested in src/tests/tableModel.test.ts.
 */
import type { MeldView, PlayerView } from '@jade/game-engine';
import { TILE_COUNT, kindOf } from '@jade/rules-hkos';
import type { Seat } from '@jade/shared';

export const toVisual = (logical: number, viewer: number): Seat => (((logical - viewer) % 4) + 4) % 4 as Seat;
export const toLogical = (visual: number, viewer: number): Seat => (((visual + viewer) % 4) + 4) % 4 as Seat;

/** A tile as the client may know it: `kind` is null when its face is hidden. */
export interface VisualTile {
  readonly id: number;
  readonly kind: number | null;
}

export interface VisualMeld {
  readonly type: MeldView['type'];
  readonly concealed: boolean;
  /** Face-down tiles have kind null (concealed kongs show their two outer tiles face down). */
  readonly tiles: readonly VisualTile[];
}

export interface TableModel {
  readonly active: boolean;
  readonly viewer: Seat;
  /** Per visual seat. Own tiles have kinds; others' concealed tiles are placeholders. */
  readonly hands: readonly (readonly VisualTile[])[];
  /** Own freshly drawn tile (shown separated), if any. */
  readonly drawnTileId: number | null;
  /** Visual seat whose last hand tile should be shown separated (current drawer). */
  readonly drawnSeat: Seat | null;
  readonly discards: readonly (readonly VisualTile[])[];
  readonly melds: readonly (readonly VisualMeld[])[];
  readonly bonus: readonly (readonly VisualTile[])[];
  /** Tiles taken from the head / tail (replacement draws) of the wall this hand. */
  readonly wallHeadTaken: number;
  readonly wallTailTaken: number;
  readonly wallBreak: number;
  /** Visual seat expected to act (turn owner, or discarder during a claim window). */
  readonly activeSeat: Seat | null;
  /** Visual seat of the dealer. */
  readonly dealerSeat: Seat;
  /** Seat winds by visual seat (0–3 = E S W N). */
  readonly seatWinds: readonly number[];
}

export const EMPTY_TABLE: TableModel = {
  active: false,
  viewer: 0,
  hands: [[], [], [], []],
  drawnTileId: null,
  drawnSeat: null,
  discards: [[], [], [], []],
  melds: [[], [], [], []],
  bonus: [[], [], [], []],
  wallHeadTaken: 0,
  wallTailTaken: 0,
  wallBreak: 0,
  activeSeat: null,
  dealerSeat: 0,
  seatWinds: [0, 1, 2, 3],
};

const known = (id: number): VisualTile => ({ id, kind: kindOf(id) });

function meldTiles(m: MeldView, seatIndex: number, meldIndex: number): VisualTile[] {
  if (m.tiles && m.kind !== null) {
    const ts = m.tiles.map(known);
    // A concealed kong is laid out with its two end tiles face down (still visible to its owner in the HUD).
    if (m.type === 'kong' && m.concealed) return ts.map((t, i) => (i === 0 || i === 3 ? { id: t.id, kind: null } : t));
    return ts;
  }
  // Opponent's concealed kong: four face-down tiles with synthetic ids.
  return [0, 1, 2, 3].map((i) => ({ id: -1000 - seatIndex * 100 - meldIndex * 4 - i, kind: null }));
}

export function toTableModel(view: PlayerView | null): TableModel {
  if (!view || view.viewer === null) return EMPTY_TABLE;
  const viewer = view.viewer;
  const byVisual = <T,>(f: (logical: Seat) => T): T[] => [0, 1, 2, 3].map((v) => f(toLogical(v, viewer)));
  const seat = (l: Seat) => view.seats[l]!;
  const p = view.phase;

  const hands = byVisual((l) => {
    const s = seat(l);
    if (s.hand) {
      const sorted = s.hand.slice().sort((a, b) => kindOf(a) - kindOf(b) || a - b);
      // Keep the freshly drawn tile last so it renders separated.
      const drawn = l === viewer && p.type === 'selfAction' && p.seat === viewer ? p.drawn : null;
      const ordered = drawn !== null && sorted.includes(drawn) ? [...sorted.filter((t) => t !== drawn), drawn] : sorted;
      return ordered.map(known);
    }
    return Array.from({ length: s.concealedCount }, (_, i) => ({ id: -1 - l * 20 - i, kind: null }));
  });

  let tail = 0;
  for (const s of view.seats) tail += s.bonus.length + s.melds.filter((m) => m.type === 'kong').length;
  const head = TILE_COUNT - view.wallTotal - tail;

  const drawnSeat =
    p.type === 'selfAction' && (p.source === 'draw' || p.source === 'replacement') ? toVisual(p.seat, viewer) : null;
  const drawnTileId = p.type === 'selfAction' && p.seat === viewer ? p.drawn : null;
  const activeLogical = p.type === 'selfAction' || p.type === 'awaitingDraw' ? p.seat : p.type === 'claimWindow' ? p.from : null;

  return {
    active: p.type !== 'matchOver',
    viewer,
    hands,
    drawnTileId: drawnSeat === 0 ? drawnTileId : null,
    drawnSeat,
    discards: byVisual((l) => seat(l).discards.map(known)),
    melds: byVisual((l) => seat(l).melds.map((m, i) => ({ type: m.type, concealed: m.concealed, tiles: meldTiles(m, l, i) }))),
    bonus: byVisual((l) => seat(l).bonus.map(known)),
    wallHeadTaken: Math.max(0, head),
    wallTailTaken: Math.max(0, tail),
    // Deterministic, public: where the wall is broken depends only on dealer and hand number.
    wallBreak: (toVisual(view.dealer, viewer) * 18 + 4 + ((view.handNumber * 5) % 11)) * 2,
    activeSeat: activeLogical === null ? null : toVisual(activeLogical, viewer),
    dealerSeat: toVisual(view.dealer, viewer),
    seatWinds: byVisual((l) => seat(l).seatWind),
  };
}
