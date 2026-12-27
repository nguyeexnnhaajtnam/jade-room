/**
 * PLACEHOLDER CHARACTER GENERATOR.
 *
 * Builds a stylised low-poly, PS2-era-inspired seated human entirely in code:
 *  - ONE SkinnedMesh, ONE MeshStandardMaterial (vertex-painted colours)
 *  - 34-bone shared skeleton (see skeleton.ts), smooth weights across joints
 *  - ~5–8k triangles, detail concentrated in head, hair, shoulders, arms and hands
 *
 * These are NOT production characters. Replace them with licensed/authored GLBs
 * through `CharacterDefinition.glbUrl` (see README → Asset replacement).
 */
import * as THREE from 'three';
import { createRng } from '../util/rng';
import type { RigBones } from '../animation/poseBaker';
import type { AttachmentPoints } from '../animation/ik';
import type { Appearance, CharacterDefinition } from './definitions';
import { BONE_NAMES, BONE_PARENTS, bindPositions, sided, type BoneName, type Side, type V3 } from './skeleton';

type W = ReadonlyArray<readonly [BoneName, number]>;

export interface PlaceholderCharacter extends RigBones {
  readonly mesh: THREE.SkinnedMesh;
  readonly skeleton: THREE.Skeleton;
  readonly material: THREE.MeshStandardMaterial;
  readonly attachments: AttachmentPoints;
  readonly stats: { readonly triangles: number; readonly bones: number; readonly materials: number };
  dispose(): void;
}

const one = (b: BoneName): W => [[b, 1]];
const blend = (a: BoneName, b: BoneName, t: number): W => {
  const c = THREE.MathUtils.clamp(t, 0, 1);
  if (c <= 0) return one(a);
  if (c >= 1) return one(b);
  return [
    [a, 1 - c],
    [b, c],
  ];
};

// ---------------------------------------------------------------------------
// Accumulator: merges parts into one skinned geometry
// ---------------------------------------------------------------------------

class Accumulator {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly si: number[] = [];
  readonly sw: number[] = [];
  readonly idx: number[] = [];
  private readonly boneIndex = new Map<BoneName, number>(BONE_NAMES.map((n, i) => [n, i]));
  private readonly color = new THREE.Color();

  constructor(private readonly rng: () => number) {}

  add(geo: THREE.BufferGeometry, color: string | ((p: THREE.Vector3, i: number) => THREE.Color), weights: W | ((p: THREE.Vector3, i: number) => W), jitter = 0.035): void {
    if (!geo.attributes.normal) geo.computeVertexNormals();
    const p = geo.attributes.position as THREE.BufferAttribute;
    const n = geo.attributes.normal as THREE.BufferAttribute;
    const base = this.pos.length / 3;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      this.pos.push(v.x, v.y, v.z);
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      const c = typeof color === 'string' ? this.color.set(color) : color(v, i);
      const j = 1 + (this.rng() - 0.5) * jitter * 2;
      this.col.push(c.r * j, c.g * j, c.b * j);
      const w = typeof weights === 'function' ? weights(v, i) : weights;
      const list = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const total = list.reduce((s, e) => s + e[1], 0) || 1;
      for (let k = 0; k < 4; k++) {
        const e = list[k];
        this.si.push(e ? this.boneIndex.get(e[0])! : 0);
        this.sw.push(e ? e[1] / total : 0);
      }
    }
    if (geo.index) {
      const ia = geo.index;
      for (let i = 0; i < ia.count; i++) this.idx.push(base + ia.getX(i));
    } else {
      for (let i = 0; i < p.count; i++) this.idx.push(base + i);
    }
    geo.dispose();
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.sw, 4));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------------------
// Primitives
// ---------------------------------------------------------------------------

interface Ring {
  readonly c: V3;
  readonly rx: number;
  /** Radius along the second ring axis (Z for 'y' lofts, Y for 'z' lofts). */
  readonly rz: number;
  readonly w: W;
  /** Multiplier on colour, for painted shading. */
  readonly shade?: number;
}

/**
 * Lofts a closed tube through elliptical rings. Ring planes are perpendicular
 * to `axis`. Returns per-vertex weights alongside the geometry.
 */
function loft(rings: readonly Ring[], segs: number, axis: 'y' | 'z', caps: [boolean, boolean]): { geo: THREE.BufferGeometry; weights: W[]; shades: number[] } {
  const pos: number[] = [];
  const weights: W[] = [];
  const shades: number[] = [];
  const idx: number[] = [];
  const point = (r: Ring, a: number): V3 => {
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    return axis === 'y' ? [r.c[0] + r.rx * ca, r.c[1], r.c[2] + r.rz * sa] : [r.c[0] + r.rx * ca, r.c[1] + r.rz * sa, r.c[2]];
  };
  rings.forEach((r) => {
    for (let s = 0; s < segs; s++) {
      pos.push(...point(r, (s / segs) * Math.PI * 2));
      weights.push(r.w);
      shades.push(r.shade ?? 1);
    }
  });
  const side: number[] = [];
  for (let i = 0; i < rings.length - 1; i++) {
    for (let s = 0; s < segs; s++) {
      const a = i * segs + s;
      const b = i * segs + ((s + 1) % segs);
      const c = (i + 1) * segs + s;
      const d = (i + 1) * segs + ((s + 1) % segs);
      side.push(a, c, b, b, c, d);
    }
  }
  // Orientation check: first triangle normal must point away from ring centre.
  const vA = new THREE.Vector3(...(pos.slice(side[0]! * 3, side[0]! * 3 + 3) as V3));
  const vB = new THREE.Vector3(...(pos.slice(side[1]! * 3, side[1]! * 3 + 3) as V3));
  const vC = new THREE.Vector3(...(pos.slice(side[2]! * 3, side[2]! * 3 + 3) as V3));
  const nrm = new THREE.Vector3().subVectors(vB, vA).cross(new THREE.Vector3().subVectors(vC, vA));
  const out = vA.clone().sub(new THREE.Vector3(...rings[0]!.c));
  const flip = nrm.dot(out) < 0;
  for (let t = 0; t < side.length; t += 3) {
    if (flip) idx.push(side[t]!, side[t + 2]!, side[t + 1]!);
    else idx.push(side[t]!, side[t + 1]!, side[t + 2]!);
  }
  const addCap = (ringIdx: number, inward: V3) => {
    const r = rings[ringIdx]!;
    const start = pos.length / 3;
    pos.push(...r.c);
    weights.push(r.w);
    shades.push(r.shade ?? 1);
    for (let s = 0; s < segs; s++) {
      pos.push(...point(r, (s / segs) * Math.PI * 2));
      weights.push(r.w);
      shades.push(r.shade ?? 1);
    }
    const tris: number[] = [];
    for (let s = 0; s < segs; s++) tris.push(start, start + 1 + s, start + 1 + ((s + 1) % segs));
    const a = new THREE.Vector3(...(pos.slice(tris[0]! * 3, tris[0]! * 3 + 3) as V3));
    const b = new THREE.Vector3(...(pos.slice(tris[1]! * 3, tris[1]! * 3 + 3) as V3));
    const c = new THREE.Vector3(...(pos.slice(tris[2]! * 3, tris[2]! * 3 + 3) as V3));
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    const wrong = n.dot(new THREE.Vector3(...inward)) > 0;
    for (let t = 0; t < tris.length; t += 3) {
      if (wrong) idx.push(tris[t]!, tris[t + 2]!, tris[t + 1]!);
      else idx.push(tris[t]!, tris[t + 1]!, tris[t + 2]!);
    }
  };
  if (rings.length > 1) {
    const first = rings[0]!.c;
    const second = rings[1]!.c;
    const last = rings[rings.length - 1]!.c;
    const prev = rings[rings.length - 2]!.c;
    if (caps[0]) addCap(0, [second[0] - first[0], second[1] - first[1], second[2] - first[2]]);
    if (caps[1]) addCap(rings.length - 1, [prev[0] - last[0], prev[1] - last[1], prev[2] - last[2]]);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return { geo, weights, shades };
}

interface EllipsoidOpts {
  readonly ws?: number;
  readonly hs?: number;
  readonly thetaLength?: number;
  readonly rot?: V3;
  readonly deform?: (p: THREE.Vector3) => void;
}

function ellipsoid(center: V3, radii: V3, o: EllipsoidOpts = {}): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, o.ws ?? 10, o.hs ?? 7, 0, Math.PI * 2, 0, o.thetaLength ?? Math.PI);
  g.deleteAttribute('uv');
  const p = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    o.deform?.(v);
    p.setXYZ(i, v.x * radii[0], v.y * radii[1], v.z * radii[2]);
  }
  if (o.rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...o.rot)));
  g.translate(...center);
  g.computeVertexNormals();
  return g;
}

function box(center: V3, size: V3, rot: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(...size);
  g.deleteAttribute('uv');
  g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  g.translate(...center);
  return g;
}

// ---------------------------------------------------------------------------
// Body part generators
// ---------------------------------------------------------------------------

const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Point along a two-segment polyline (joint at t=0.5). */
function polyline(a: V3, b: V3, c: V3, t: number): V3 {
  return t <= 0.5 ? lerp3(a, b, t / 0.5) : lerp3(b, c, (t - 0.5) / 0.5);
}

function sampleProfile(profile: readonly [number, number, number][], t: number): [number, number] {
  for (let i = 0; i < profile.length - 1; i++) {
    const [t0, x0, z0] = profile[i]!;
    const [t1, x1, z1] = profile[i + 1]!;
    if (t >= t0 && t <= t1) {
      const k = (t - t0) / (t1 - t0 || 1);
      return [x0 + (x1 - x0) * k, z0 + (z1 - z0) * k];
    }
  }
  const last = profile[profile.length - 1]!;
  return [last[1], last[2]];
}

const LIMB_TS = [0, 0.08, 0.17, 0.27, 0.37, 0.44, 0.5, 0.56, 0.63, 0.72, 0.81, 0.9, 0.96, 1];

function limbRings(
  pts: [V3, V3, V3],
  profile: readonly [number, number, number][],
  weights: (t: number) => W,
  from: number,
  to: number,
  inflate: number,
): Ring[] {
  const ts = [from, ...LIMB_TS.filter((t) => t > from + 0.02 && t < to - 0.02), to];
  return ts.map((t) => {
    const [rx, rz] = sampleProfile(profile, t);
    return { c: polyline(pts[0], pts[1], pts[2], t), rx: rx * inflate, rz: rz * inflate, w: weights(t), shade: 1 - 0.12 * t };
  });
}

function spineWeights(yNorm: number): W {
  const chain: BoneName[] = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'];
  const joints = [1.03, 1.15, 1.28, 1.455];
  const band = 0.045;
  for (let i = 0; i < joints.length; i++) {
    const j = joints[i]!;
    if (yNorm < j - band) return one(chain[i]!);
    if (yNorm <= j + band) return blend(chain[i]!, chain[i + 1]!, (yNorm - (j - band)) / (2 * band));
  }
  return one('Neck');
}

interface Ctx {
  readonly acc: Accumulator;
  readonly bind: Record<BoneName, V3>;
  readonly h: number;
  readonly app: Appearance;
  readonly sR: number; // shoulder ratio
  readonly hR: number; // hip ratio
  readonly headC: V3;
  readonly hs: number; // head scale
}

function shaded(hex: string, shades: number[]): (p: THREE.Vector3, i: number) => THREE.Color {
  const base = new THREE.Color(hex);
  const c = new THREE.Color();
  return (_p, i) => c.copy(base).multiplyScalar(shades[i] ?? 1);
}

function addLoft(ctx: Ctx, rings: Ring[], segs: number, color: string, axis: 'y' | 'z' = 'y', caps: [boolean, boolean] = [true, true]): void {
  const { geo, weights, shades } = loft(rings, segs, axis, caps);
  ctx.acc.add(geo, shaded(color, shades), (_p, i) => weights[i]!);
}

function buildTorso(ctx: Ctx): void {
  const { h, app, sR, hR } = ctx;
  const fem = app.feminine;
  // [yNorm, rx, rz, zOff]
  const male: [number, number, number, number][] = [
    [0.845, 0.118, 0.08, -0.01],
    [0.88, 0.152, 0.1, -0.01],
    [0.93, 0.163, 0.104, -0.008],
    [1.0, 0.153, 0.1, 0.0],
    [1.08, 0.146, 0.098, 0.004],
    [1.16, 0.151, 0.1, 0.008],
    [1.24, 0.163, 0.107, 0.012],
    [1.31, 0.172, 0.11, 0.012],
    [1.365, 0.176, 0.104, 0.0],
    [1.41, 0.158, 0.088, -0.01],
    [1.445, 0.1, 0.07, -0.015],
    [1.47, 0.062, 0.056, -0.016],
  ];
  const female: [number, number, number, number][] = [
    [0.845, 0.12, 0.082, -0.012],
    [0.88, 0.16, 0.104, -0.014],
    [0.93, 0.17, 0.106, -0.012],
    [1.0, 0.15, 0.096, 0.0],
    [1.08, 0.118, 0.086, 0.004],
    [1.16, 0.124, 0.09, 0.01],
    [1.23, 0.148, 0.112, 0.02],
    [1.29, 0.152, 0.11, 0.02],
    [1.35, 0.155, 0.096, 0.004],
    [1.4, 0.142, 0.082, -0.008],
    [1.44, 0.09, 0.064, -0.014],
    [1.47, 0.056, 0.05, -0.016],
  ];
  const table = fem ? female : male;
  const bump = (y: number) => Math.exp(-Math.pow((y - 1.06) / 0.09, 2));
  const ring = ([y, rx, rz, z]: [number, number, number, number], inflate = 1): Ring => {
    const widthRatio = y > 1.2 ? sR : y < 1.02 ? hR : 1;
    const belly = app.belly * bump(y);
    return {
      c: [0, y * h, z + belly * 0.6],
      rx: rx * widthRatio * inflate + belly * 0.3,
      rz: rz * inflate + belly,
      w: spineWeights(y),
      shade: 0.82 + 0.18 * THREE.MathUtils.smoothstep(y, 0.85, 1.3),
    };
  };

  if (app.outfit === 'cheongsam') {
    addLoft(ctx, table.map((r) => ring(r)), 18, app.cloth);
    const skirt = [
      { c: [0, 0.49 * h, -0.005], rx: 0.145, rz: 0.084, w: blend('UpperLeg_L', 'UpperLeg_R', 0.5) },
      { c: [0, 0.64 * h, -0.01], rx: 0.157, rz: 0.095, w: blend('UpperLeg_L', 'UpperLeg_R', 0.5) },
      { c: [0, 0.85 * h, -0.012], rx: 0.172, rz: 0.112, w: one('Hips') },
      { c: [0, 0.93 * h, -0.012], rx: 0.174, rz: 0.109, w: one('Hips') },
    ] satisfies Ring[];
    addLoft(ctx, skirt, 18, app.cloth, 'y', [false, false]);
  } else {
    const trousers = app.outfit === 'suit' ? app.cloth : app.cloth2;
    const lower = table.filter((r) => r[0] <= 1.0);
    addLoft(ctx, lower.map((r) => ring(r, 1.02)), 16, trousers, 'y', [true, false]);
    // Belt
    addLoft(ctx, [ring([0.955, 0.162, 0.104, -0.006], 1.06), ring([0.985, 0.158, 0.102, -0.002], 1.06)], 16, app.accent, 'y', [false, false]);
    const top = table.filter((r) => r[0] >= 0.97);
    const inflate = app.outfit === 'suit' || app.outfit === 'cardigan' ? 1.07 : 1.04;
    addLoft(ctx, top.map((r) => ring(r, inflate)), 18, app.cloth, 'y', [false, true]);
  }
}

function buildOutfitDetails(ctx: Ctx): void {
  const { acc, h, app, sR } = ctx;
  const neckY = 1.45 * h;
  switch (app.outfit) {
    case 'retroShirt': {
      // Open pointed collar
      for (const sx of [1, -1]) {
        acc.add(box([sx * 0.055, neckY - 0.012, 0.055], [0.07, 0.012, 0.05], [0.35, sx * 0.55, sx * -0.35]), '#f3efe4', one('Spine2'));
      }
      // Button placket + buttons
      acc.add(box([0, 1.2 * h, 0.124], [0.022, 0.32 * h, 0.006], [-0.05, 0, 0]), '#efeadd', (p) => spineWeights(p.y / h));
      for (let i = 0; i < 4; i++) acc.add(box([0, (1.33 - i * 0.08) * h, 0.128], [0.007, 0.007, 0.004]), '#cfc6b0', spineWeights(1.33 - i * 0.08));
      // Chest pocket
      acc.add(box([0.075 * sR, 1.3 * h, 0.118], [0.05, 0.055, 0.006], [-0.1, 0.15, 0]), '#e2dccd', one('Spine2'));
      break;
    }
    case 'cardigan': {
      acc.add(box([0, 1.365 * h, 0.107], [0.103, 0.13 * h, 0.033], [0.26, 0, 0]), '#e8dbc0', one('Spine2'));
      for (const sx of [-1, 1]) {
        acc.add(box([sx * 0.044, 1.36 * h, 0.122], [0.025, 0.195 * h, 0.014], [0.22, 0, sx * -0.32]), '#99754f', one('Spine2'));
        acc.add(box([sx * 0.103, 1.11 * h, 0.15], [0.068, 0.054, 0.01], [0, sx * 0.4, 0]), '#a6845d', one('Spine1'));
      }
      for (let i = 0; i < 3; i++) {
        const y = 1.22 - i * 0.06;
        acc.add(ellipsoid([0, y * h, 0.138 + i * 0.017], [0.009, 0.009, 0.005], { ws: 6, hs: 4 }), '#674638', spineWeights(y));
      }
      break;
    }
    case 'cheongsam': {
      // Mandarin collar with gold piping
      addLoft(
        ctx,
        [
          { c: [0, 1.445 * h, -0.012], rx: 0.062, rz: 0.058, w: blend('Spine2', 'Neck', 0.5) },
          { c: [0, 1.5 * h, -0.006], rx: 0.058, rz: 0.054, w: one('Neck') },
        ],
        14,
        app.cloth,
        'y',
        [false, false],
      );
      addLoft(
        ctx,
        [
          { c: [0, 1.5 * h, -0.006], rx: 0.059, rz: 0.055, w: one('Neck') },
          { c: [0, 1.507 * h, -0.006], rx: 0.059, rz: 0.055, w: one('Neck') },
        ],
        14,
        app.accent,
        'y',
        [false, false],
      );
      // Diagonal frog-button closure toward the right armpit
      for (let i = 0; i < 4; i++) {
        const t = i / 3;
        acc.add(ellipsoid([-0.02 - t * 0.09, (1.42 - t * 0.09) * h, 0.105 - t * 0.02], [0.012, 0.006, 0.006], { ws: 6, hs: 4 }), app.accent, one('Spine2'));
      }
      acc.add(box([-0.05, 1.37 * h, 0.108], [0.11, 0.006, 0.004], [0, 0.2, -0.75]), app.accent, one('Spine2'));
      break;
    }
    case 'suit': {
      // Shirt collar + V of shirt + tie + lapels
      addLoft(
        ctx,
        [
          { c: [0, 1.44 * h, -0.012], rx: 0.066, rz: 0.062, w: blend('Spine2', 'Neck', 0.4) },
          { c: [0, 1.485 * h, -0.008], rx: 0.062, rz: 0.058, w: one('Neck') },
        ],
        14,
        app.cloth2,
        'y',
        [false, false],
      );
      acc.add(box([0, 1.36 * h, 0.112], [0.07, 0.15, 0.008], [-0.12, 0, 0]), app.cloth2, one('Spine2'));
      acc.add(box([0, 1.33 * h, 0.122], [0.03, 0.2, 0.008], [-0.1, 0, 0]), app.accent, (p) => spineWeights(p.y / h));
      for (let i = 0; i < 3; i++) {
        const y = 1.38 - i * 0.05;
        acc.add(box([0, y * h, 0.129 + i * 0.005], [0.025, 0.004, 0.002], [-0.1, 0, 0.33]), '#af8f72', spineWeights(y));
      }
      acc.add(box([0, 1.43 * h, 0.1], [0.032, 0.022, 0.018]), app.accent, one('Spine2'));
      for (const sx of [1, -1]) {
        acc.add(box([sx * 0.05, 1.33 * h, 0.125], [0.05, 0.19, 0.008], [-0.12, 0, sx * 0.3]), '#15161b', one('Spine2'));
      }
      for (let i = 0; i < 2; i++) acc.add(box([0.006, (1.12 - i * 0.07) * h, 0.128], [0.012, 0.012, 0.006]), '#0e0e12', one('Spine'));
      break;
    }
  }
}

/** Head shape in unit-sphere space; hair caps reuse it so they never z-fight with the scalp. */
function headDeform(app: Appearance): (p: THREE.Vector3) => void {
  return (p) => {
    if (p.y < 0) {
      const k = Math.pow(-p.y, 1.4);
      p.x *= 1 - (app.feminine ? 0.4 : 0.33) * k;
      if (p.z > 0) p.z *= 1 - 0.08 * k;
      if (p.y < -0.55 && p.z > 0.2) p.z += 0.08 * (-p.y - 0.55);
    }
    if (p.z < 0) p.z *= 1.06;
    if (Math.abs(p.x) > 0.75 && p.y > -0.2 && p.y < 0.5) p.x *= 0.97;
  };
}

function buildNeckAndHead(ctx: Ctx): void {
  const { acc, h, app, headC, hs } = ctx;
  addLoft(
    ctx,
    [
      { c: [0, 1.42 * h, -0.02], rx: 0.056, rz: 0.058, w: blend('Spine2', 'Neck', 0.5) },
      { c: [0, 1.5 * h, -0.016], rx: 0.05, rz: 0.054, w: one('Neck') },
      { c: [0, headC[1] - 0.06, -0.006], rx: 0.048, rz: 0.052, w: blend('Neck', 'Head', 0.7) },
    ],
    12,
    app.skin,
    'y',
    [false, false],
  );

  const R: V3 = [0.079 * hs * (app.feminine ? 0.95 : 1), 0.117 * hs, 0.097 * hs];
  acc.add(
    ellipsoid(headC, R, {
      ws: 22,
      hs: 16,
      deform: headDeform(app),
    }),
    (p) => {
      const c = new THREE.Color(app.skin);
      // Painted cheek warmth and slightly darker jaw shadow.
      const cheek = Math.exp(-Math.pow((Math.abs(p.x) - 0.045) / 0.02, 2) - Math.pow((p.y - headC[1] + 0.02) / 0.02, 2));
      if (p.z > headC[2] + 0.06) c.lerp(new THREE.Color('#d8846a'), cheek * (app.feminine ? 0.35 : 0.15));
      return c;
    },
    one('Head'),
    0.02,
  );

  const fz = headC[2];
  const fy = headC[1];
  const S = hs;
  // Nose
  acc.add(ellipsoid([0, fy - 0.014 * S, fz + 0.094 * S], [0.011, 0.022, 0.016], { ws: 8, hs: 6, rot: [-0.25, 0, 0] }), app.skin, one('Head'));
  // Ears
  for (const sx of [1, -1]) {
    acc.add(ellipsoid([sx * 0.078 * S, fy - 0.002, fz - 0.004], [0.01, 0.026, 0.017], { ws: 8, hs: 6, rot: [0, sx * 0.35, 0] }), app.skin, one('Head'));
  }
  // Eyes (white + iris), brows
  for (const sx of [1, -1]) {
    const ex = sx * 0.032 * S;
    const ey = fy + 0.016 * S;
    acc.add(ellipsoid([ex, ey, fz + 0.085 * S], [0.0125, 0.0075, 0.006], { ws: 8, hs: 5 }), '#e6dfd2', one('Head'), 0.0);
    acc.add(ellipsoid([ex, ey, fz + 0.0895 * S], [0.0062, 0.0068, 0.003], { ws: 8, hs: 5 }), '#1b120e', one('Head'), 0.0);
    if (app.feminine) {
      acc.add(box([ex + sx * 0.002, ey + 0.0065, fz + 0.089 * S], [0.026, 0.0026, 0.004], [0, 0, sx * -0.08]), '#120c0a', one('Head'), 0);
    }
    const browTilt = app.brow === 'stern' ? sx * 0.22 : app.brow === 'soft' ? sx * -0.12 : sx * 0.05;
    const browThick = app.feminine ? 0.0035 : 0.0062;
    acc.add(box([ex, ey + 0.019 * S, fz + 0.088 * S], [0.03, browThick, 0.008], [-0.15, sx * 0.25, browTilt]), app.hair, one('Head'), 0);
  }
  // Mouth
  acc.add(ellipsoid([0, fy - 0.05 * S, fz + 0.084 * S], [0.019, app.feminine ? 0.0058 : 0.0045, 0.008], { ws: 10, hs: 5 }), app.lips, one('Head'), 0);
  if (app.outfit === 'cheongsam') {
    for (const sx of [1, -1]) acc.add(ellipsoid([sx * 0.08 * S, fy - 0.03, fz + 0.002], [0.006, 0.006, 0.006], { ws: 6, hs: 4 }), app.accent, one('Head'), 0);
  }

  buildHair(ctx, R);
}

const X_AXIS = new THREE.Vector3(1, 0, 0);

function buildHair(ctx: Ctx, R: V3): void {
  const { acc, app, headC } = ctx;
  const hair = app.hair;
  const [cx, cy, cz] = headC;
  const cap = (scale: V3, tilt: number, lift = 0.0, theta = 0.56) =>
    acc.add(
      ellipsoid([cx, cy + lift, cz - 0.004], [R[0] * scale[0], R[1] * scale[1], R[2] * scale[2]], {
        ws: 20,
        hs: 10,
        thetaLength: Math.PI * theta,
        rot: [-tilt, 0, 0],
        deform: (p) => {
          // Follow the scalp shape (rotated into the cap's tilted frame and back).
          p.applyAxisAngle(X_AXIS, -tilt);
          headDeform(app)(p);
          p.applyAxisAngle(X_AXIS, tilt);
        },
      }),
      hair,
      one('Head'),
      0.05,
    );
  switch (app.hairStyle) {
    case 'sidePart': {
      cap([1.1, 1.07, 1.1], 0.32, 0.004, 0.42);
      // Swept fringe (part on the character's left), side volumes and back.
      acc.add(ellipsoid([cx - 0.012, cy + 0.075, cz + 0.06], [0.07, 0.026, 0.045], { ws: 12, hs: 6, rot: [0.25, 0, 0.22] }), hair, one('Head'), 0.05);
      acc.add(ellipsoid([cx + 0.05, cy + 0.088, cz + 0.035], [0.035, 0.018, 0.05], { ws: 10, hs: 5, rot: [0.1, 0, -0.35] }), hair, one('Head'), 0.05);
      for (const sx of [1, -1]) acc.add(ellipsoid([cx + sx * 0.074, cy + 0.025, cz - 0.005], [0.016, 0.048, 0.07], { ws: 10, hs: 6 }), hair, one('Head'), 0.05);
      acc.add(ellipsoid([cx, cy + 0.018, cz - 0.062], [0.074, 0.062, 0.048], { ws: 12, hs: 7 }), hair, one('Head'), 0.05);
      break;
    }
    case 'cropped': {
      cap([1.06, 1.04, 1.07], 0.3, 0.0, 0.47);
      acc.add(ellipsoid([cx, cy + 0.01, cz - 0.058], [0.074, 0.058, 0.048], { ws: 12, hs: 7 }), hair, one('Head'), 0.06);
      for (const sx of [1, -1]) acc.add(ellipsoid([cx + sx * 0.074, cy + 0.01, cz - 0.015], [0.012, 0.04, 0.055], { ws: 8, hs: 5 }), hair, one('Head'), 0.06);
      break;
    }
    case 'chignon': {
      cap([1.1, 1.08, 1.09], 0.28, 0.004, 0.44);
      acc.add(ellipsoid([cx, cy + 0.035, cz - 0.115], [0.055, 0.05, 0.045], { ws: 14, hs: 9 }), hair, one('Head'), 0.05);
      acc.add(ellipsoid([cx, cy + 0.035, cz - 0.16], [0.012, 0.012, 0.012], { ws: 6, hs: 4 }), app.accent, one('Head'), 0);
      for (const sx of [1, -1]) {
        acc.add(ellipsoid([cx + sx * 0.074, cy + 0.0, cz - 0.01], [0.022, 0.07, 0.078], { ws: 12, hs: 8, rot: [0, 0, sx * 0.08] }), hair, one('Head'), 0.05);
      }
      acc.add(ellipsoid([cx + 0.022, cy + 0.08, cz + 0.055], [0.065, 0.024, 0.04], { ws: 12, hs: 6, rot: [0.2, 0, -0.3] }), hair, one('Head'), 0.05);
      break;
    }
    case 'slickBack': {
      cap([1.07, 1.06, 1.08], 0.38, 0.006, 0.46);
      acc.add(ellipsoid([cx, cy + 0.092, cz + 0.02], [0.068, 0.03, 0.08], { ws: 14, hs: 6 }), hair, one('Head'), 0.03);
      acc.add(ellipsoid([cx, cy + 0.016, cz - 0.058], [0.077, 0.064, 0.05], { ws: 12, hs: 7 }), hair, one('Head'), 0.03);
      for (const sx of [1, -1]) acc.add(ellipsoid([cx + sx * 0.074, cy + 0.02, cz - 0.01], [0.014, 0.042, 0.065], { ws: 8, hs: 5 }), hair, one('Head'), 0.03);
      break;
    }
  }
}

function buildArm(ctx: Ctx, side: Side): void {
  const { acc, bind, app, h } = ctx;
  const sx = side === 'L' ? 1 : -1;
  const up = bind[sided('UpperArm', side)];
  const lo = bind[sided('LowerArm', side)];
  const hand = bind[sided('Hand', side)];
  const start: V3 = [up[0] - sx * 0.005, up[1] + 0.025, up[2]];
  const pts: [V3, V3, V3] = [start, lo, hand];
  const fem = app.feminine ? 0.88 : 1;
  const prof: [number, number, number][] = [
    [0, 0.052 * fem, 0.056 * fem],
    [0.25, 0.047 * fem, 0.05 * fem],
    [0.5, 0.039 * fem, 0.041 * fem],
    [0.62, 0.04 * fem, 0.044 * fem],
    [0.85, 0.031 * fem, 0.032 * fem],
    [1, 0.021 * fem, 0.027 * fem],
  ];
  const UA = sided('UpperArm', side);
  const LA = sided('LowerArm', side);
  const HA = sided('Hand', side);
  const weights = (t: number): W => {
    if (t < 0.17) return blend('Spine2', UA, 0.65 + 0.35 * t / 0.17);
    if (t < 0.42) return one(UA);
    if (t < 0.58) return blend(UA, LA, (t - 0.42) / 0.16);
    if (t < 0.9) return one(LA);
    return blend(LA, HA, (t - 0.9) / 0.1);
  };
  const armStrip = (start: number, end: number, inflate: number, color: string, segments: number) => {
    addLoft(ctx, limbRings(pts, prof, weights, start, end, inflate), segments, color, 'y', [false, false]);
  };

  // Shoulder cap (deltoid)
  const deltoidColor = app.cloth;
  const dScale = app.outfit === 'suit' ? 1.15 : app.outfit === 'retroShirt' ? 1.05 : 1;
  acc.add(
    ellipsoid([up[0] - sx * 0.022, up[1] + 0.008, up[2]], [0.072 * dScale * fem, 0.062 * dScale, 0.064 * dScale * fem], { ws: 12, hs: 8 }),
    deltoidColor,
    [
      [UA, 0.65],
      ['Spine2', 0.35],
    ],
  );

  let sleeveEnd = 0;
  let sleeveInflate = 1;
  let sleeveColor = app.cloth;
  switch (app.outfit) {
    case 'retroShirt':
      sleeveEnd = 0.4;
      sleeveInflate = 1.3;
      break;
    case 'cheongsam':
      sleeveEnd = 0.16;
      sleeveInflate = 1.14;
      break;
    case 'suit':
      sleeveEnd = 0.93;
      sleeveInflate = 1.22;
      break;
    case 'cardigan':
      sleeveEnd = 0.87;
      sleeveInflate = 1.2;
      break;
  }
  if (sleeveEnd > 0) {
    armStrip(0, sleeveEnd, sleeveInflate, sleeveColor, 14);
  }
  if (app.outfit === 'suit') {
    armStrip(0.9, 0.965, 1.12, app.cloth2, 12);
    if (side === 'L') armStrip(0.955, 0.985, 1.25, '#b8963e', 10);
  }
  const skinFrom = Math.max(0, sleeveEnd - 0.04);
  armStrip(skinFrom, 1, 1, app.skin, 12);
  buildHand(ctx, side);
  void h;
}

function buildHand(ctx: Ctx, side: Side): void {
  const { acc, bind, app } = ctx;
  const sx = side === 'L' ? 1 : -1;
  const hand = bind[sided('Hand', side)];
  const fem = app.feminine ? 0.9 : 1;
  const HA = sided('Hand', side);
  acc.add(ellipsoid([hand[0] + sx * 0.002, hand[1] - 0.039, hand[2] - 0.004], [0.015 * fem, 0.053 * fem, 0.036 * fem], { ws: 10, hs: 8 }), app.skin, one(HA));

  const finger = (b1: BoneName, b2: BoneName, base: V3, len1: number, len2: number, r: number, dir: V3 = [0, -1, 0]) => {
    const joint: V3 = [base[0] + dir[0] * len1, base[1] + dir[1] * len1, base[2] + dir[2] * len1];
    const tip: V3 = [joint[0] + dir[0] * len2, joint[1] + dir[1] * len2, joint[2] + dir[2] * len2];
    const nearTip: V3 = lerp3(joint, tip, 0.8);
    const rings: Ring[] = [
      { c: base, rx: r * 1.05, rz: r * 1.1, w: blend(HA, b1, 0.6) },
      { c: lerp3(base, joint, 0.5), rx: r, rz: r * 1.05, w: one(b1) },
      { c: joint, rx: r * 0.92, rz: r * 0.98, w: blend(b1, b2, 0.5) },
      { c: nearTip, rx: r * 0.8, rz: r * 0.85, w: one(b2) },
      { c: tip, rx: r * 0.35, rz: r * 0.4, w: one(b2) },
    ];
    addLoft(ctx, rings, 6, app.skin, 'y', [false, true]);
  };
  const I1 = sided('Index1', side);
  const I2 = sided('Index2', side);
  const M1 = sided('Middle1', side);
  const M2 = sided('Middle2', side);
  const T1 = sided('Thumb1', side);
  const T2 = sided('Thumb2', side);
  const fx = hand[0] + sx * 0.002;
  const fy = hand[1] - 0.088 * fem;
  const r = 0.0092 * fem;
  finger(I1, I2, [fx, fy, hand[2] + 0.028 * fem], 0.04 * fem, 0.034 * fem, r);
  finger(M1, M2, [fx, fy - 0.002, hand[2] + 0.008 * fem], 0.045 * fem, 0.038 * fem, r * 1.02);
  finger(M1, M2, [fx, fy, hand[2] - 0.012 * fem], 0.042 * fem, 0.035 * fem, r * 0.97);
  finger(M1, M2, [fx, fy + 0.006, hand[2] - 0.032 * fem], 0.033 * fem, 0.028 * fem, r * 0.85);
  const t1 = bind[T1];
  finger(T1, T2, [t1[0] - sx * 0.006, t1[1], t1[2]], 0.035 * fem, 0.03 * fem, r * 1.18, new THREE.Vector3(-sx * 0.15, -0.8, 0.55).normalize().toArray() as V3);
  if (app.feminine) {
    // Painted nails hint
    acc.add(ellipsoid([fx, fy - 0.08 * fem, hand[2] + 0.028 * fem], [0.004, 0.004, 0.004], { ws: 4, hs: 3 }), app.lips, one(I2), 0);
  }
}

function buildLeg(ctx: Ctx, side: Side): void {
  const { acc, bind, app } = ctx;
  const UL = sided('UpperLeg', side);
  const LL = sided('LowerLeg', side);
  const FT = sided('Foot', side);
  const TO = sided('Toe', side);
  const up = bind[UL];
  const lo = bind[LL];
  const ft = bind[FT];
  const fem = app.feminine ? 0.92 : 1;
  const pts: [V3, V3, V3] = [[up[0], up[1] + 0.02, up[2]], lo, ft];
  const prof: [number, number, number][] = [
    [0, 0.086 * fem, 0.09 * fem],
    [0.2, 0.08 * fem, 0.084 * fem],
    [0.45, 0.058 * fem, 0.06 * fem],
    [0.5, 0.053 * fem, 0.056 * fem],
    [0.6, 0.055 * fem, 0.062 * fem],
    [0.8, 0.042 * fem, 0.045 * fem],
    [0.95, 0.032 * fem, 0.034 * fem],
    [1, 0.03 * fem, 0.032 * fem],
  ];
  const weights = (t: number): W => {
    if (t < 0.44) return one(UL);
    if (t < 0.56) return blend(UL, LL, (t - 0.44) / 0.12);
    if (t < 0.96) return one(LL);
    return blend(LL, FT, ((t - 0.96) / 0.04) * 0.5);
  };
  if (app.outfit === 'cheongsam') {
    addLoft(ctx, limbRings(pts, prof, weights, 0.1, 1, 0.98), 12, app.skin, 'y', [false, false]);
  } else {
    const trousers = app.outfit === 'suit' ? app.cloth : app.cloth2;
    addLoft(ctx, limbRings(pts, prof, weights, 0, 1, app.outfit === 'cardigan' ? 1.18 : 1.13), 14, trousers, 'y', [false, true]);
  }

  // Shoe, lofted heel→toe along Z.
  const x = ft[0];
  const shoe: [number, number, number, number][] = app.feminine
    ? [
        [-0.06, 0.026, 0.024, 0.07],
        [-0.035, 0.032, 0.03, 0.068],
        [0.03, 0.036, 0.026, 0.045],
        [0.1, 0.036, 0.018, 0.024],
        [0.15, 0.02, 0.012, 0.016],
      ]
    : [
        [-0.07, 0.032, 0.03, 0.045],
        [-0.045, 0.042, 0.045, 0.05],
        [0.02, 0.046, 0.042, 0.045],
        [0.09, 0.048, 0.032, 0.034],
        [0.14, 0.042, 0.024, 0.027],
        [0.168, 0.026, 0.016, 0.022],
      ];
  const shoeRings: Ring[] = shoe.map(([z, rx, ry, y]) => ({
    c: [x, y, ft[2] + z],
    rx,
    rz: ry,
    w: z > 0.07 ? blend(FT, TO, 0.6) : one(FT),
    shade: 0.9 + z,
  }));
  addLoft(ctx, shoeRings, 10, app.shoes, 'z', [true, true]);
  if (app.feminine) acc.add(box([x, 0.025, ft[2] - 0.055], [0.018, 0.05, 0.018]), app.shoes, one(FT));
}

// ---------------------------------------------------------------------------
// Public builder
// ---------------------------------------------------------------------------

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function buildPlaceholderCharacter(def: CharacterDefinition): PlaceholderCharacter {
  const prop = def.proportions;
  const app = def.appearance;
  const bind = bindPositions(prop);
  const h = prop.height;
  const hs = app.feminine ? 0.96 : 1;
  const headC: V3 = [0, bind.Head[1] + 0.113 * hs, 0.012];
  const acc = new Accumulator(createRng(hashString(def.id)));
  const ctx: Ctx = { acc, bind, h, app, sR: prop.shoulderHalf / 0.185, hR: prop.hipHalf / 0.09, headC, hs };

  buildTorso(ctx);
  buildOutfitDetails(ctx);
  buildNeckAndHead(ctx);
  buildArm(ctx, 'L');
  buildArm(ctx, 'R');
  buildLeg(ctx, 'L');
  buildLeg(ctx, 'R');

  const geometry = acc.build();
  geometry.name = `${def.id}-placeholder`;

  // Skeleton
  const root = new THREE.Group();
  root.name = def.id;
  const bones = {} as Record<BoneName, THREE.Bone>;
  const bindPosition = {} as Record<BoneName, THREE.Vector3>;
  const bindQuaternion = {} as Record<BoneName, THREE.Quaternion>;
  for (const name of BONE_NAMES) {
    const bone = new THREE.Bone();
    bone.name = name;
    bones[name] = bone;
  }
  for (const name of BONE_NAMES) {
    const parent = BONE_PARENTS[name];
    const wp = bind[name];
    const pp = parent ? bind[parent] : ([0, 0, 0] as V3);
    bones[name].position.set(wp[0] - pp[0], wp[1] - pp[1], wp[2] - pp[2]);
    if (parent) bones[parent].add(bones[name]);
    bindPosition[name] = bones[name].position.clone();
    bindQuaternion[name] = bones[name].quaternion.clone();
  }

  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 1,
    metalness: 0,
    name: `${def.id}-folded-paper`,
  });
  // A matte base and discrete lighting bands make each fold read like coloured paper.
  // Reuse the vertex colours and existing geometry for the cutout look.
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
vec3 paperLight = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
float strength = dot(paperLight, vec3(0.2126, 0.7152, 0.0722))
  / max(0.01, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
float shade = 0.42 + 0.22 * smoothstep(0.15, 0.23, strength)
  + 0.24 * smoothstep(0.34, 0.44, strength)
  + 0.21 * smoothstep(0.62, 0.74, strength);
reflectedLight.directDiffuse = vec3(0.0);
reflectedLight.indirectDiffuse = diffuseColor.rgb * shade;
reflectedLight.directSpecular = vec3(0.0);
reflectedLight.indirectSpecular = vec3(0.0);`,
    );
  };
  material.customProgramCacheKey = () => 'jade-folded-paper-v1';
  const mesh = new THREE.SkinnedMesh(geometry, material);
  mesh.name = `${def.id}-mesh`;
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  root.add(bones.Hips);
  root.add(mesh);
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => bones[n]));
  mesh.bind(skeleton);

  const handL = new THREE.Object3D();
  handL.name = 'HandAttach_L';
  handL.position.set(-0.012, -0.05, 0);
  bones.Hand_L.add(handL);
  const handR = new THREE.Object3D();
  handR.name = 'HandAttach_R';
  handR.position.set(0.012, -0.05, 0);
  bones.Hand_R.add(handR);

  const triangles = (geometry.index?.count ?? 0) / 3;
  return {
    root,
    mesh,
    skeleton,
    material,
    bones,
    bindPosition,
    bindQuaternion,
    attachments: { handL, handR },
    stats: { triangles, bones: skeleton.bones.length, materials: 1 },
    dispose() {
      geometry.dispose();
      material.dispose();
      skeleton.dispose();
    },
  };
}
