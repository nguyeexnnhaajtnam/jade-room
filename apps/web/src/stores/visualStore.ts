/**
 * Visual-only animation state, intentionally separate from authoritative game state.
 * Discard "flights" describe how a tile travels from its old on-screen position to
 * its discard slot. Read imperatively inside render loops (no React re-render).
 */
import type { Vec3 } from '../mahjong/layout';
import type { Seat } from '@jade/shared';

export interface TileFlight {
  readonly tileId: number;
  readonly from: Vec3;
  /** Quaternion [x, y, z, w] at departure. */
  readonly fromQuat: readonly [number, number, number, number];
  readonly startMs: number;
}

/** A tile just drawn, about to be set into the hand. `startMs` may lie in the future. */
export interface TileDraw {
  readonly startMs: number;
}

const flights = new Map<number, TileFlight>();
const draws = new Map<Seat, TileDraw>();

export const visualState = {
  draws,
  /** Most recent discard, marked on the table until the next one (or until it is claimed). */
  lastDiscardId: null as number | null,
  addFlight(f: TileFlight): void {
    flights.set(f.tileId, f);
  },
  getFlight(tileId: number): TileFlight | undefined {
    return flights.get(tileId);
  },
  endFlight(tileId: number): void {
    flights.delete(tileId);
  },
  clear(): void {
    flights.clear();
    draws.clear();
    visualState.lastDiscardId = null;
  },
  /** Last known world transform of each tile in the player's hand (written by the hand renderer). */
  handTransforms: new Map<number, { pos: Vec3; quat: readonly [number, number, number, number] }>(),
};

const smooth = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Own discard: one short slide from the hand to its slot. */
export const OWN_DISCARD_MS = 320;
/** Other seats: the tile appears as the hand reaches the spot, and is set down there. */
export const DISCARD_LAND_MS = 420;
export const DRAW_LAND_MS = 800;
const DROP_MS = 180;
const DROP_HEIGHT = 0.02;
export const DRAW_MS = DRAW_LAND_MS + DROP_MS;
/** A draw waits this long after a discard, so the two are seen one after the other. */
export const DRAW_AFTER_DISCARD_MS = 700;

/** Height above the resting place of a tile being set down at `landMs`: null before (not shown), 0 once down. */
export function dropHeight(elapsedMs: number, landMs: number): number | null {
  return elapsedMs < landMs ? null : DROP_HEIGHT * (1 - smooth(elapsedMs, landMs, landMs + DROP_MS));
}

export function ownDiscardProgress(elapsedMs: number): number {
  return smooth(elapsedMs, 0, OWN_DISCARD_MS);
}

/** Same for the tile a seat has just drawn; forgets the draw once the tile is down. */
export function drawnTileHeight(seat: Seat, now: number): number | null {
  const draw = draws.get(seat);
  if (!draw) return 0;
  const h = dropHeight(now - draw.startMs, seat === 0 ? 0 : DRAW_LAND_MS);
  if (h === 0) draws.delete(seat);
  return h;
}
