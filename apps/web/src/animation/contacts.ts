/**
 * Static contact avoidance for baked poses.
 *
 * Procedural poses are authored with IK targets, but a target alone says nothing
 * about the palm, fingers, forearm or elbow. After each arm is solved, the arm is
 * approximated by probe spheres. If any sphere overlaps an obstacle box (table
 * slab, rim, tile rows, walls, discard zones), the baker searches nearby goals
 * (wrist height / depth, elbow swing) for one that clears it (see poseBaker.ts).
 *
 * Probe spheres are fitted to the rig's actual skinned mesh when one is available:
 * each arm bone's vertices are sliced along the bone and each slice gets a bounding
 * sphere in bone space. Rigs without a mesh fall back to coarse bone-based probes.
 *
 * Boxes are axis-aligned in character-local space (character faces +Z). They
 * stay axis-aligned because every seat is a multiple of 90° from the table.
 */
import * as THREE from 'three';
import { isOptionalArmBone } from '../characters/rigMapping';
import { sided, type Side } from '../characters/skeleton';

export interface ContactEnv {
  readonly boxes: readonly THREE.Box3[];
  /** Extra clearance (m) added to every probe, so interpolation between baked keys stays clear. */
  readonly margin?: number;
  /** Table slab in character space: hands crossing between lap and table top are routed round its edge. */
  readonly slab?: { readonly top: number; readonly bottom: number; readonly edgeZ: number };
}

export interface ProbeSphere {
  readonly center: THREE.Vector3;
  readonly radius: number;
}

/** A probe sphere fixed to a bone (centre in the bone's local space). */
interface BoneSphere {
  readonly bone: THREE.Object3D;
  readonly local: THREE.Vector3;
  readonly radius: number;
}

const ARM_PARTS = ['UpperArm', 'LowerArm', 'Hand', 'Thumb1', 'Thumb2', 'Index1', 'Index2', 'Middle1', 'Middle2'] as const;

export interface ArmProbeSet {
  readonly side: Side;
  readonly spheres: readonly BoneSphere[];
}

/** Principal axis of a point cloud (power iteration on the covariance). */
function principalAxis(points: readonly THREE.Vector3[], mean: THREE.Vector3): THREE.Vector3 {
  const c = [0, 0, 0, 0, 0, 0]; // xx xy xz yy yz zz
  for (const p of points) {
    const x = p.x - mean.x;
    const y = p.y - mean.y;
    const z = p.z - mean.z;
    c[0]! += x * x;
    c[1]! += x * y;
    c[2]! += x * z;
    c[3]! += y * y;
    c[4]! += y * z;
    c[5]! += z * z;
  }
  const v = new THREE.Vector3(0.3, 1, 0.2).normalize();
  for (let i = 0; i < 16; i++) {
    v.set(c[0]! * v.x + c[1]! * v.y + c[2]! * v.z, c[1]! * v.x + c[3]! * v.y + c[4]! * v.z, c[2]! * v.x + c[4]! * v.y + c[5]! * v.z);
    if (v.lengthSq() < 1e-20) return new THREE.Vector3(0, 1, 0);
    v.normalize();
  }
  return v;
}

/** Slices one bone's vertices along its main axis; each slice becomes a bounding sphere. */
function fitBoneSpheres(bone: THREE.Object3D, points: THREE.Vector3[]): BoneSphere[] {
  if (points.length === 0) return [];
  const mean = points.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(points.length);
  const axis = principalAxis(points, mean);
  const proj = points.map((p) => _a.subVectors(p, mean).dot(axis));
  const lo = Math.min(...proj);
  const hi = Math.max(...proj);
  const perp = points.map((p, i) => _a.subVectors(p, mean).addScaledVector(axis, -proj[i]!).length()).sort((a, b) => a - b);
  const thickness = Math.max(0.006, perp[Math.floor(perp.length * 0.9)]!);
  const slices = Math.max(1, Math.min(10, Math.ceil((hi - lo) / thickness)));
  const out: BoneSphere[] = [];
  for (let s = 0; s < slices; s++) {
    const a = lo + ((hi - lo) * s) / slices;
    const b = lo + ((hi - lo) * (s + 1)) / slices;
    const slice = points.filter((_, i) => proj[i]! >= a - 1e-9 && proj[i]! <= b + 1e-9);
    if (slice.length === 0) continue;
    const c = slice.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(slice.length);
    let r = 0;
    for (const p of slice) r = Math.max(r, p.distanceTo(c));
    out.push({ bone, local: c, radius: r });
  }
  return out;
}

/**
 * Flat parts (palm, the side-by-side finger chains) are badly bounded by slice spheres:
 * one sphere wide enough for the palm is far thicker than the palm. Those bones are
 * bucketed into small cubic cells instead, one sphere per occupied cell.
 */
const CELL = 0.016;
function fitCellSpheres(bone: THREE.Object3D, points: THREE.Vector3[]): BoneSphere[] {
  const cells = new Map<string, THREE.Vector3[]>();
  for (const p of points) {
    const key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)},${Math.floor(p.z / CELL)}`;
    let list = cells.get(key);
    if (!list) cells.set(key, (list = []));
    list.push(p);
  }
  const out: BoneSphere[] = [];
  for (const list of cells.values()) {
    const c = list.reduce((acc, p) => acc.add(p), new THREE.Vector3()).divideScalar(list.length);
    let r = 0.003;
    for (const p of list) r = Math.max(r, p.distanceTo(c));
    out.push({ bone, local: c, radius: r });
  }
  return out;
}
const CELL_FITTED = /^(Hand|Thumb|Index|Middle|Ring|Pinky)/;

/** Bones whose skinned vertices form the arm surface: contract bones plus optional finger joints. */
function isArmBone(name: string, side: Side): boolean {
  return (ARM_PARTS as readonly string[]).some((part) => sided(part, side) === name) || isOptionalArmBone(name, side);
}

const meshCache = new WeakMap<THREE.SkinnedMesh, Map<Side, ArmProbeSet>>();

/**
 * Fits probe spheres to the skinned arm vertices of `meshes` (cached per first mesh). A
 * production character splits its arm surface over several meshes (bare forearm and hand in
 * the skin mesh, sleeve and cuff in the clothing mesh), so all of them contribute. Bones are
 * matched by object, so meshes with different joint orders but one shared skeleton combine.
 */
export function meshArmProbes(meshes: THREE.SkinnedMesh | readonly THREE.SkinnedMesh[], side: Side): ArmProbeSet {
  const list: readonly THREE.SkinnedMesh[] = Array.isArray(meshes) ? meshes : [meshes as THREE.SkinnedMesh];
  const key = list[0]!;
  let perSide = meshCache.get(key);
  if (!perSide) {
    perSide = new Map();
    meshCache.set(key, perSide);
  }
  const cached = perSide.get(side);
  if (cached) return cached;
  const buckets = new Map<THREE.Object3D, THREE.Vector3[]>();
  // Vertices blended across a joint: bounded by a sphere at the joint (child bone origin),
  // which stays valid however far the joint bends.
  const jointRadius = new Map<THREE.Object3D, number>();
  const v = new THREE.Vector3();
  const w4: { idx: number; w: number }[] = [];
  for (const mesh of list) {
    const skeleton = mesh.skeleton;
    const wanted = new Set<number>();
    skeleton.bones.forEach((b, i) => {
      if (isArmBone(b.name, side)) wanted.add(i);
    });
    const pos = mesh.geometry.getAttribute('position');
    const si = mesh.geometry.getAttribute('skinIndex');
    const sw = mesh.geometry.getAttribute('skinWeight');
    for (let i = 0; i < pos.count; i++) {
      w4.length = 0;
      for (let k = 0; k < 4; k++) w4.push({ idx: si.getComponent(i, k), w: sw.getComponent(i, k) });
      w4.sort((a, b) => b.w - a.w);
      const best = w4[0]!.idx;
      if (!wanted.has(best)) continue;
      const second = w4[1]!;
      if (second.w >= 0.2 && second.idx !== best) {
        const a = skeleton.bones[best]!;
        const b = skeleton.bones[second.idx]!;
        const joint = a.parent === b ? best : b.parent === a ? second.idx : -1;
        if (joint >= 0 && wanted.has(joint)) {
          v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(skeleton.boneInverses[joint]!);
          const jb = skeleton.bones[joint]!;
          jointRadius.set(jb, Math.max(jointRadius.get(jb) ?? 0, v.length()));
          continue;
        }
      }
      // Bind-pose vertex into the dominant bone's local space.
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.bindMatrix).applyMatrix4(skeleton.boneInverses[best]!);
      const bone = skeleton.bones[best]!;
      let bucket = buckets.get(bone);
      if (!bucket) buckets.set(bone, (bucket = []));
      bucket.push(v.clone());
    }
  }
  const spheres: BoneSphere[] = [];
  for (const [bone, points] of buckets) {
    spheres.push(...(CELL_FITTED.test(bone.name) ? fitCellSpheres(bone, points) : fitBoneSpheres(bone, points)));
  }
  for (const [bone, r] of jointRadius) spheres.push({ bone, local: new THREE.Vector3(), radius: r });
  const set = { side, spheres };
  perSide.set(side, set);
  return set;
}

/** Coarse fallback when no skinned mesh is available (sizes suit a ~1.7 m adult). */
export function boneArmProbes(bones: Readonly<Record<string, THREE.Object3D>>, side: Side): ArmProbeSet {
  const b = (n: string) => bones[sided(n as 'Hand', side)]!;
  const lower = b('LowerArm');
  const hand = b('Hand');
  const forearm = hand.position.clone();
  const spheres: BoneSphere[] = [];
  for (const t of [0, 0.25, 0.5, 0.75]) spheres.push({ bone: lower, local: forearm.clone().multiplyScalar(t), radius: 0.04 });
  spheres.push({ bone: hand, local: new THREE.Vector3(), radius: 0.03 });
  for (const n of ['Index1', 'Middle1', 'Thumb1']) spheres.push({ bone: b(n), local: new THREE.Vector3(), radius: 0.018 });
  for (const n of ['Index2', 'Middle2', 'Thumb2']) {
    const bone = b(n);
    spheres.push({ bone, local: new THREE.Vector3(), radius: 0.014 }, { bone, local: bone.position.clone().setLength(0.035), radius: 0.012 });
  }
  return { side, spheres };
}

/** Current probe spheres for an arm, in the coordinate space of `space` (usually the character root). */
export function armProbes(set: ArmProbeSet, space: THREE.Object3D, margin = 0): ProbeSphere[] {
  // Object3D.localToWorld refreshes the whole parent chain on every call, which dominated
  // baking time. Refresh each bone once and share the matrices between its spheres.
  space.updateWorldMatrix(true, false);
  _inverse.copy(space.matrixWorld).invert();
  const fresh = new Set<THREE.Object3D>();
  return set.spheres.map((s) => {
    refreshWorld(s.bone, space, fresh);
    return { center: s.local.clone().applyMatrix4(s.bone.matrixWorld).applyMatrix4(_inverse), radius: s.radius + margin };
  });
}

const _inverse = new THREE.Matrix4();

/** Updates world matrices from `space` (already current) down to `o`, skipping those in `fresh`. */
function refreshWorld(o: THREE.Object3D, space: THREE.Object3D, fresh: Set<THREE.Object3D>): void {
  if (o === space || fresh.has(o)) return;
  if (o.parent) refreshWorld(o.parent, space, fresh);
  o.updateWorldMatrix(false, false);
  fresh.add(o);
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/**
 * Vertical correction that clears the sphere from the box (0 when clear). Positive lifts the
 * sphere over the box top; negative drops it under the box bottom, chosen when the
 * sphere centre is below the box's mid-height (e.g. hands resting in the lap).
 */
export function liftOutOf(s: ProbeSphere, box: THREE.Box3): number {
  // Clear along a single axis: the common case, decided without the full distance.
  const { center: c, radius: r } = s;
  if (c.y - box.max.y >= r || box.min.y - c.y >= r || c.z - box.max.z >= r || box.min.z - c.z >= r || c.x - box.max.x >= r || box.min.x - c.x >= r) return 0;
  box.clampPoint(s.center, _b);
  if (_b.distanceToSquared(s.center) >= s.radius * s.radius) return 0;
  const dx = Math.max(box.min.x - s.center.x, 0, s.center.x - box.max.x);
  const dz = Math.max(box.min.z - s.center.z, 0, s.center.z - box.max.z);
  const h2 = dx * dx + dz * dz;
  const rise = h2 < s.radius * s.radius ? Math.sqrt(s.radius * s.radius - h2) : 0;
  if (s.center.y < (box.min.y + box.max.y) / 2) return Math.min(0, box.min.y - rise - s.center.y);
  return Math.max(0, box.max.y + rise - s.center.y);
}

/**
 * Total overlap of a probe set (sum over probes of the deepest correction each needs).
 * Stops early once the sum reaches `limit`: the caller only needs to know it is no better.
 */
export function penetration(probes: readonly ProbeSphere[], env: ContactEnv, limit = Infinity): number {
  let sum = 0;
  for (const s of probes) {
    let worst = 0;
    for (const box of env.boxes) worst = Math.max(worst, Math.abs(liftOutOf(s, box)));
    sum += worst;
    if (sum >= limit) return sum;
  }
  return sum;
}

/** Signed vertical correction for the whole probe set; lifting wins over dropping. */
export function requiredLift(probes: readonly ProbeSphere[], env: ContactEnv): number {
  let up = 0;
  let down = 0;
  for (const s of probes) {
    for (const box of env.boxes) {
      const d = liftOutOf(s, box);
      if (d > up) up = d;
      else if (d < down) down = d;
    }
  }
  return up > 0 ? up : down;
}