/**
 * Contact boxes around a seated character, derived from the table layout and
 * expressed in that character's local space (faces +Z, seat centre at origin).
 */
import * as THREE from 'three';
import type { ContactEnv } from '../animation/contacts';
import type { Seat } from '@jade/shared';
import {
  DISCARD_COLS,
  DISCARD_ROW_Z,
  SEAT_Z,
  TABLE_HALF,
  TABLE_TOP_Y,
  TILE_D,
  TILE_H,
  TILE_W,
  WALL_STACKS,
  discardSlot,
  handSlot,
  placementQuat,
  seatToWorld,
  seatYaw,
  wallSlot,
  type TilePlacement,
} from '../mahjong/layout';
import type { CharacterDefinition } from './definitions';

const RIM = 0.045;
const RIM_TOP = TABLE_TOP_Y + 0.014;
const SLAB_BOTTOM = TABLE_TOP_Y - 0.045;

/** Matrix taking world space into the character's local space (mirrors CharacterSlot). */
export function worldToCharacter(seat: Seat, seatOffsetX: number): THREE.Matrix4 {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...seatToWorld(seat, [seatOffsetX, 0, SEAT_Z])),
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), seatYaw(seat) + Math.PI),
    new THREE.Vector3(1, 1, 1),
  );
  return m.invert();
}

const _c = new THREE.Vector3();
function expandByTile(box: THREE.Box3, p: TilePlacement): void {
  const [x, y, z, w] = placementQuat(p);
  const q = new THREE.Quaternion(x, y, z, w);
  for (let i = 0; i < 8; i++) {
    _c.set(i & 1 ? TILE_W / 2 : -TILE_W / 2, i & 2 ? TILE_H / 2 : -TILE_H / 2, i & 4 ? TILE_D / 2 : -TILE_D / 2);
    _c.applyQuaternion(q).add(new THREE.Vector3(...p.position));
    box.expandByPoint(_c);
  }
}

/** World-space obstacle boxes on and around the table. */
export function tableObstaclesWorld(): THREE.Box3[] {
  const H = TABLE_HALF;
  const boxes: THREE.Box3[] = [
    new THREE.Box3(new THREE.Vector3(-H, SLAB_BOTTOM, -H), new THREE.Vector3(H, TABLE_TOP_Y, H)),
    new THREE.Box3(new THREE.Vector3(-H, TABLE_TOP_Y, -H), new THREE.Vector3(H, RIM_TOP, -H + RIM)),
    new THREE.Box3(new THREE.Vector3(-H, TABLE_TOP_Y, H - RIM), new THREE.Vector3(H, RIM_TOP, H)),
    new THREE.Box3(new THREE.Vector3(-H, TABLE_TOP_Y, -H), new THREE.Vector3(-H + RIM, RIM_TOP, H)),
    new THREE.Box3(new THREE.Vector3(H - RIM, TABLE_TOP_Y, -H), new THREE.Vector3(H, RIM_TOP, H)),
  ];
  for (const seat of [0, 1, 2, 3] as Seat[]) {
    const hand = new THREE.Box3();
    for (let i = 0; i < 14; i++) expandByTile(hand, handSlot(seat, i, 14, true));
    boxes.push(hand);
    const discards = new THREE.Box3();
    for (let i = 0; i < DISCARD_COLS * DISCARD_ROW_Z.length; i++) expandByTile(discards, discardSlot(seat, i));
    boxes.push(discards);
  }
  // One box per wall side (two tiles high).
  const sides = [new THREE.Box3(), new THREE.Box3(), new THREE.Box3(), new THREE.Box3()];
  for (let i = 0; i < WALL_STACKS * 8; i++) expandByTile(sides[Math.floor(Math.floor(i / 2) / WALL_STACKS)]!, wallSlot(i, 0));
  boxes.push(...sides);
  return boxes;
}

const ORIGIN = new THREE.Vector3(0, 0.8, 0);
const snap = (v: number) => Math.round(v * 1e6) / 1e6;
function snapBox(b: THREE.Box3): THREE.Box3 {
  b.min.set(snap(b.min.x), snap(b.min.y), snap(b.min.z));
  b.max.set(snap(b.max.x), snap(b.max.y), snap(b.max.z));
  return b;
}

export function tableContactEnv(def: Pick<CharacterDefinition, 'seat' | 'seatOffsetX'>): ContactEnv {
  const m = worldToCharacter(def.seat, def.seatOffsetX ?? 0);
  return {
    // Snapped to 1 µm: rotating by 90° multiples leaves ~1e-16 float noise, which would make
    // the pose solver break ties differently per seat. Equivalent chairs must bake identically.
    boxes: tableObstaclesWorld()
      .map((b) => snapBox(b.clone().applyMatrix4(m)))
      // Canonical order (nearest first): the solver resolves overlapping boxes in list order,
      // so a character must see its surroundings in the same order from every chair.
      .sort((p, q) => p.distanceToPoint(ORIGIN) - q.distanceToPoint(ORIGIN) || p.min.z - q.min.z || p.min.x - q.min.x),
    margin: 0.008,
    slab: { top: TABLE_TOP_Y, bottom: SLAB_BOTTOM, edgeZ: SEAT_Z - TABLE_HALF },
  };
}
