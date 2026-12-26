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
  readonly durationMs: number;
}

const flights = new Map<number, TileFlight>();
const draws = new Map<Seat, { startMs: number; from: Vec3 }>();

export const visualState = {
  draws,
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
  },
  /** Last known world transform of each tile in the player's hand (written by the hand renderer). */
  handTransforms: new Map<number, { pos: Vec3; quat: readonly [number, number, number, number] }>(),
};

/** Ease-out cubic progress for a flight at `nowMs`, clamped to [0, 1]. */
export function flightProgress(f: TileFlight, nowMs: number): number {
  const t = Math.min(1, Math.max(0, (nowMs - f.startMs) / f.durationMs));
  return 1 - Math.pow(1 - t, 3);
}
