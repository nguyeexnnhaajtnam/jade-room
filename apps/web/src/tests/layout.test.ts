import { describe, expect, it } from 'vitest';
import { SEATS, type Seat } from '@jade/shared';
import { TABLE_HALF, TABLE_TOP_Y, TILE_D, WALL_Z, TILE_H, bonusSlot, discardSlot, footprint, handSlot, meldSlot, seatToWorld, wallSlot, type TilePlacement } from '../mahjong/layout';

function overlaps(a: TilePlacement, b: TilePlacement): boolean {
  const fa = footprint(a);
  const fb = footprint(b);
  const eps = 1e-4;
  return fa.minX < fb.maxX - eps && fb.minX < fa.maxX - eps && fa.minZ < fb.maxZ - eps && fb.minZ < fa.maxZ - eps && Math.abs(a.position[1] - b.position[1]) < 0.01;
}

describe('table layout', () => {
  it('maps seats around the table (player at +Z, next seat on the right at +X)', () => {
    const p = (s: Seat) => seatToWorld(s, [0, 0, 1]);
    expect(p(0)[2]).toBeCloseTo(1);
    expect(p(1)[0]).toBeCloseTo(1);
    expect(p(2)[2]).toBeCloseTo(-1);
    expect(p(3)[0]).toBeCloseTo(-1);
  });

  it('places 144 distinct, non-overlapping wall slots on the table', () => {
    const slots = Array.from({ length: 144 }, (_, i) => wallSlot(i, 30));
    const keys = new Set(slots.map((s) => s.position.map((v) => v.toFixed(4)).join(',')));
    expect(keys.size).toBe(144);
    for (let i = 0; i < slots.length; i++) {
      for (let j = i + 1; j < slots.length; j++) expect(overlaps(slots[i]!, slots[j]!)).toBe(false);
      const [x, , z] = slots[i]!.position;
      expect(Math.abs(x)).toBeLessThan(TABLE_HALF);
      expect(Math.abs(z)).toBeLessThan(TABLE_HALF);
    }
  });

  it('keeps discard zones of different seats from overlapping each other or the wall', () => {
    const discards = SEATS.flatMap((s) => Array.from({ length: 24 }, (_, i) => discardSlot(s, i)));
    for (let i = 0; i < discards.length; i++) {
      for (let j = i + 1; j < discards.length; j++) expect(overlaps(discards[i]!, discards[j]!)).toBe(false);
    }
    const walls = Array.from({ length: 144 }, (_, i) => wallSlot(i, 0)).filter((w) => w.position[1] < 0.78);
    for (const d of discards) for (const w of walls) expect(overlaps(d, w)).toBe(false);
  });

  it('keeps exposed melds and bonus tiles clear of walls, discards, hands and each other', () => {
    // Typical worst case: three melds (incl. one kong = 10 tiles) and four bonus tiles per seat.
    const exposed = SEATS.flatMap((s) => [
      ...Array.from({ length: 10 }, (_, i) => meldSlot(s, Math.min(2, Math.floor(i / 3)), i)),
      ...Array.from({ length: 4 }, (_, i) => bonusSlot(s, i)),
    ]);
    for (let i = 0; i < exposed.length; i++) for (let j = i + 1; j < exposed.length; j++) expect(overlaps(exposed[i]!, exposed[j]!)).toBe(false);
    const others = [
      ...Array.from({ length: 144 }, (_, i) => wallSlot(i, 0)).filter((w) => w.position[1] < 0.78),
      ...SEATS.flatMap((s) => Array.from({ length: 24 }, (_, i) => discardSlot(s, i))),
    ];
    for (const e of exposed) for (const o of others) expect(overlaps(e, o)).toBe(false);
    for (const e of exposed) for (const s of SEATS) for (let i = 0; i < 14; i++) {
      const h = footprint(handSlot(s, i, 14, true));
      const f = footprint(e);
      expect(f.minX < h.maxX && h.minX < f.maxX && f.minZ < h.maxZ && h.minZ < f.maxZ).toBe(false);
    }
  });

  it("shows the player's own discards over their wall in first person", () => {
    const [, eyeY, eyeZ] = CAMERA_MODES.firstPerson.target;
    const wallTop = TABLE_TOP_Y + 2 * TILE_D;
    const wallEdge = WALL_Z - TILE_H / 2;
    // Where the sight line over the wall's far top edge reaches the height of a discard's face.
    const visibleFrom = wallEdge - ((wallTop - (TABLE_TOP_Y + TILE_D)) * (eyeZ - wallEdge)) / (eyeY - wallTop);
    for (let i = 0; i < 24; i++) expect(footprint(discardSlot(0, i)).maxZ).toBeLessThanOrEqual(visibleFrom);
  });

  it('separates the drawn tile from the rest of the hand', () => {
    const a = handSlot(0, 12, 14, true).position[0];
    const b = handSlot(0, 13, 14, true).position[0];
    const c = handSlot(0, 11, 14, true).position[0];
    expect(b - a).toBeGreaterThan(a - c);
  });
});

import { CAMERA_MODES, clampOrbit, damp, orbitPosition, segmentHitsSphere } from '../camera/cameraMath';

describe('camera math', () => {
  it('clamps orbit within mode limits', () => {
    const l = CAMERA_MODES.shoulder;
    const c = clampOrbit({ yaw: 9, pitch: -9, distance: 99 }, l);
    expect(c).toEqual({ yaw: l.yaw[1], pitch: l.pitch[0], distance: l.distance[1] });
  });

  it('places the default shoulder camera behind and to the right of the player, above the table', () => {
    const l = CAMERA_MODES.shoulder;
    const [x, y, z] = orbitPosition(l.target, l.home);
    expect(x).toBeGreaterThan(0.15); // right shoulder (+X)
    expect(z).toBeGreaterThan(0.75); // behind the seated player's head (z ≈ 0.6)
    expect(y).toBeGreaterThan(1.3); // above head height of the seated player
  });

  it('damps toward the target without overshoot', () => {
    let v = 0;
    for (let i = 0; i < 100; i++) v = damp(v, 1, 5, 1 / 60);
    expect(v).toBeGreaterThan(0.99);
    expect(v).toBeLessThanOrEqual(1);
  });

  it('detects segment/sphere intersection', () => {
    expect(segmentHitsSphere([0, 0, -1], [0, 0, 1], [0, 0, 0], 0.1)).toBe(true);
    expect(segmentHitsSphere([0, 1, -1], [0, 1, 1], [0, 0, 0], 0.1)).toBe(false);
    expect(segmentHitsSphere([0, 0, 2], [0, 0, 3], [0, 0, 0], 0.1)).toBe(false);
  });
});

import * as THREE from 'three';
import { placementQuat } from '../mahjong/layout';

describe('placementQuat', () => {
  it('matches THREE Euler YXZ', () => {
    for (const p of [handSlot(1, 3, 14, true), discardSlot(2, 5), wallSlot(77, 10)]) {
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(p.pitch, p.yaw, 0, 'YXZ'));
      const [x, y, z, w] = placementQuat(p);
      expect(Math.abs(q.x * x + q.y * y + q.z * z + q.w * w)).toBeCloseTo(1, 6);
    }
  });
});

import { createTileGeometry } from '../mahjong/tileResources';

describe('tile geometry', () => {
  it('merges ivory body, jade back and face into one geometry with a face mask', () => {
    const g = createTileGeometry();
    expect(g.attributes.position).toBeDefined();
    expect(g.attributes.uv).toBeDefined();
    const mask = g.attributes.aFaceMask!;
    let face = 0;
    for (let i = 0; i < mask.count; i++) face += mask.getX(i);
    expect(face).toBe(6); // two triangles of the face quad
  });
});
