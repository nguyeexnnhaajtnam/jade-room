/**
 * Pure table-layout math (no Three.js) so it can be unit-tested.
 * World units are metres. Table centre is the origin; +Y is up.
 *
 * Seat frames: seat 0 (player) sits at +Z looking toward -Z. Seat s is
 * rotated s·90° around +Y, so seat 1 is on the player's right (+X),
 * seat 2 opposite (-Z) and seat 3 on the left (-X). Turn order 0→1→2→3.
 *
 * Tile local frame: X = width, Y = height, Z = thickness, face toward +Z.
 */
import type { Seat } from '@jade/shared';

export const TILE_W = 0.03;
export const TILE_H = 0.04;
export const TILE_D = 0.024;

export const TABLE_HALF = 0.5;
export const TABLE_TOP_Y = 0.76;

export const HAND_Z = 0.37;
export const WALL_Z = 0.27;
/** 144 tiles (HKOS_V1 with flowers and seasons): 18 stacks × 2 high × 4 sides. */
export const WALL_STACKS = 18;
export const WALL_TILES = WALL_STACKS * 8;
/** Exposed melds and bonus tiles lie face up between the hand and the wall. */
export const MELD_Z = 0.322;
export const DISCARD_COLS = 6;
/** Set back from the wall so its owner sees every row over the two-high wall in first person. */
export const DISCARD_ROW_Z = [0.1985, 0.158, 0.1175, 0.077] as const;
const DISCARD_SHIFT = -0.037; // pinwheel offset so neighbouring discard zones never overlap
// Pinwheel offset: with 18 stacks per side the corners of neighbouring walls must not overlap.
const WALL_SHIFT = -0.021;

/** Seat-local Z of the chair centre (character root). */
export const SEAT_Z = 0.68;

export type Vec3 = readonly [number, number, number];

export interface TilePlacement {
  readonly position: Vec3;
  /** Yaw (around world Y) then pitch (around the tile's local X). Euler order 'YXZ'. */
  readonly yaw: number;
  readonly pitch: number;
}

export function seatYaw(seat: Seat): number {
  return (seat * Math.PI) / 2;
}

/** Transforms a seat-local point into world space. */
export function seatToWorld(seat: Seat, local: Vec3): Vec3 {
  const a = seatYaw(seat);
  const c = Math.cos(a);
  const s = Math.sin(a);
  const [x, y, z] = local;
  return [x * c + z * s, y, -x * s + z * c];
}

export const PLAYER_HAND_PITCH = -0.42;

/**
 * Slot for tile `index` of `count` tiles in a seat's concealed hand. When
 * `separateLast` is true the final tile (the freshly drawn one) is offset with a gap.
 */
export function handSlot(seat: Seat, index: number, count: number, separateLast: boolean): TilePlacement {
  const spacing = TILE_W * 1.02;
  const gap = separateLast ? TILE_W * 0.55 : 0;
  const width = count * spacing + gap;
  let x = -width / 2 + spacing / 2 + index * spacing;
  if (separateLast && index === count - 1) x += gap;
  const pitch = seat === 0 ? PLAYER_HAND_PITCH : -0.08;
  const y = TABLE_TOP_Y + (TILE_H / 2) * Math.cos(pitch) + 0.001;
  return { position: seatToWorld(seat, [x, y, HAND_Z]), yaw: seatYaw(seat), pitch };
}

/** Face-up discard slot. Rows start next to the owner and move toward the centre. */
export function discardSlot(seat: Seat, index: number): TilePlacement {
  const rows = DISCARD_ROW_Z.length;
  const perLayer = DISCARD_COLS * rows;
  const layer = Math.floor(index / perLayer); // overflow stacks on top (rare)
  const i = index % perLayer;
  const row = Math.floor(i / DISCARD_COLS);
  const col = i % DISCARD_COLS;
  const x = (col - (DISCARD_COLS - 1) / 2) * TILE_W * 1.04 + DISCARD_SHIFT;
  const z = DISCARD_ROW_Z[row]!;
  const y = TABLE_TOP_Y + TILE_D / 2 + layer * TILE_D;
  return { position: seatToWorld(seat, [x, y, z]), yaw: seatYaw(seat), pitch: -Math.PI / 2 };
}

/**
 * Wall slot for the tile at `wallIndex` in draw order. Walls are 17 stacks
 * per side, two tiles high, lying face down. `breakOffset` rotates where the
 * wall is "broken" (where drawing starts).
 */
export function wallSlot(wallIndex: number, breakOffset: number): TilePlacement {
  const total = WALL_STACKS * 2 * 4;
  const s = (((wallIndex + breakOffset) % total) + total) % total;
  const stack = Math.floor(s / 2);
  const level = s % 2 === 0 ? 1 : 0; // top tile of a stack is drawn first
  const seat = Math.floor(stack / WALL_STACKS) as Seat;
  const k = stack % WALL_STACKS;
  // Draw proceeds clockwise seen from above: right-to-left along each wall from its owner's view.
  const x = ((WALL_STACKS - 1) / 2 - k) * TILE_W + WALL_SHIFT;
  const y = TABLE_TOP_Y + TILE_D / 2 + level * TILE_D;
  return { position: seatToWorld(seat, [x, y, WALL_Z]), yaw: seatYaw(seat), pitch: Math.PI / 2 };
}


/** Face-up slot for exposed meld tile `index` (counted across all melds) of a seat, from its right end. */
export function meldSlot(seat: Seat, meldIndex: number, tileIndex: number): TilePlacement {
  const x = 0.252 - TILE_W / 2 - tileIndex * TILE_W * 1.02 - meldIndex * TILE_W * 0.3;
  return { position: seatToWorld(seat, [x, TABLE_TOP_Y + TILE_D / 2, MELD_Z]), yaw: seatYaw(seat), pitch: -Math.PI / 2 };
}

/** Face-up slot for a seat's exposed flower/season tile, from its left end. */
export function bonusSlot(seat: Seat, index: number): TilePlacement {
  const x = -0.282 + TILE_W / 2 + index * TILE_W * 1.02;
  return { position: seatToWorld(seat, [x, TABLE_TOP_Y + TILE_D / 2, MELD_Z]), yaw: seatYaw(seat), pitch: -Math.PI / 2 };
}

/** Face-down variant of a placement (tile flipped onto its face). */
export function faceDown(p: TilePlacement): TilePlacement {
  return { ...p, pitch: Math.PI / 2 };
}

/** Centre of a seat's hand, used as the start point for opponent discard flights. */
export function handCenter(seat: Seat): Vec3 {
  return seatToWorld(seat, [TILE_W * 6, TABLE_TOP_Y + TILE_H / 2, HAND_Z]);
}

/** Axis-aligned XZ footprint of a placement (approximate, for overlap tests). */
export function footprint(p: TilePlacement): { minX: number; maxX: number; minZ: number; maxZ: number } {
  const flat = Math.abs(Math.abs(p.pitch) - Math.PI / 2) < 1e-6;
  const along = TILE_W / 2;
  const across = flat ? TILE_H / 2 : TILE_D / 2;
  const sideways = Math.abs(Math.sin(p.yaw)) > 0.5;
  const hx = sideways ? across : along;
  const hz = sideways ? along : across;
  const [x, , z] = p.position;
  return { minX: x - hx, maxX: x + hx, minZ: z - hz, maxZ: z + hz };
}

/** Quaternion [x, y, z, w] of a placement (Euler order YXZ: yaw, then pitch). Pure math. */
export function placementQuat(p: TilePlacement): [number, number, number, number] {
  const cy = Math.cos(p.yaw / 2);
  const sy = Math.sin(p.yaw / 2);
  const cx = Math.cos(p.pitch / 2);
  const sx = Math.sin(p.pitch / 2);
  return [cy * sx, sy * cx, -sy * sx, cy * cx];
}
