/**
 * Static interpenetration scan shared by the collision tests: a character posed at its
 * seat, sampled through every clip, must not push skinned arm/hand vertices into the table
 * slab, the rim, its own hand tiles or the tile walls.
 */
import * as THREE from 'three';
import { CHARACTERS, postureFor, type CharacterDefinition } from '../characters/definitions';
import { buildPlaceholderCharacter } from '../characters/placeholderBuilder';
import { buildClipLibrary } from '../animation/clipLibrary';
import { tableContactEnv } from '../characters/tableContacts';
import { ANIMATION_NAMES } from '../animation/clipNames';
import type { RigBones } from '../animation/poseBaker';
import {
  SEAT_Z,
  TABLE_HALF,
  TABLE_TOP_Y,
  TILE_D,
  TILE_H,
  TILE_W,
  WALL_STACKS,
  handSlot,
  placementQuat,
  seatToWorld,
  seatYaw,
  wallSlot,
  type TilePlacement,
} from '../mahjong/layout';
import type { Seat } from '@jade/shared';

interface Obb {
  readonly label: string;
  readonly center: THREE.Vector3;
  readonly inv: THREE.Quaternion;
  readonly half: THREE.Vector3;
}

function tileBox(label: string, p: TilePlacement): Obb {
  const [x, y, z, w] = placementQuat(p);
  return {
    label,
    center: new THREE.Vector3(...p.position),
    inv: new THREE.Quaternion(x, y, z, w).invert(),
    half: new THREE.Vector3(TILE_W / 2, TILE_H / 2, TILE_D / 2),
  };
}

function aabb(label: string, min: THREE.Vector3Tuple, max: THREE.Vector3Tuple): Obb {
  const c = new THREE.Vector3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2);
  const h = new THREE.Vector3((max[0] - min[0]) / 2, (max[1] - min[1]) / 2, (max[2] - min[2]) / 2);
  return { label, center: c, inv: new THREE.Quaternion(), half: h };
}

/** Depth a point sits inside the box (0 if outside). */
const _l = new THREE.Vector3();
function depthInside(b: Obb, p: THREE.Vector3): number {
  _l.copy(p).sub(b.center).applyQuaternion(b.inv);
  const dx = b.half.x - Math.abs(_l.x);
  const dy = b.half.y - Math.abs(_l.y);
  const dz = b.half.z - Math.abs(_l.z);
  return Math.max(0, Math.min(dx, dy, dz));
}

function obstaclesFor(seat: Seat): Obb[] {
  const H = TABLE_HALF;
  const boxes: Obb[] = [
    aabb('table', [-H, TABLE_TOP_Y - 0.045, -H], [H, TABLE_TOP_Y, H]),
    aabb('rimN', [-H, TABLE_TOP_Y, -H], [H, TABLE_TOP_Y + 0.014, -H + 0.045]),
    aabb('rimS', [-H, TABLE_TOP_Y, H - 0.045], [H, TABLE_TOP_Y + 0.014, H]),
    aabb('rimE', [H - 0.045, TABLE_TOP_Y, -H], [H, TABLE_TOP_Y + 0.014, H]),
    aabb('rimW', [-H, TABLE_TOP_Y, -H], [-H + 0.045, TABLE_TOP_Y + 0.014, H]),
  ];
  for (let i = 0; i < 14; i++) boxes.push(tileBox(`hand${i}`, handSlot(seat, i, 14, true)));
  for (let i = 0; i < WALL_STACKS * 2 * 4; i++) {
    const p = wallSlot(i, 0);
    boxes.push(tileBox(`wall`, p));
  }
  return boxes;
}

const fmt = (p: THREE.Vector3) => `[${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}]`;
const ARM_BONE = /^(UpperArm|LowerArm|Hand|Thumb|Index|Middle|Ring|Pinky)/;

export interface Hit {
  readonly clip: string;
  readonly t: number;
  readonly what: string;
  readonly bone: string;
  readonly depth: number;
  /** Offending vertex in character-local space, and the elbow / wrist at that moment. */
  readonly at: string;
}

/** A rig ready to bake, the skinned meshes whose surface is scanned, and its cleanup. */
export interface ScanSubject {
  readonly rig: RigBones;
  readonly meshes: readonly THREE.SkinnedMesh[];
  dispose(): void;
}

function placeholderSubject(def: CharacterDefinition): ScanSubject {
  const c = buildPlaceholderCharacter(def);
  return { rig: c, meshes: [c.mesh], dispose: () => c.dispose() };
}

export function scanCharacter(
  defOrIndex: number | CharacterDefinition,
  tolerance = 0.002,
  subject: (def: CharacterDefinition) => ScanSubject = placeholderSubject,
  production = false,
  /** Sample times per clip (default: 25 evenly spaced); for diagnosing a single interval. */
  times?: (clip: THREE.AnimationClip) => number[],
  clipFilter?: readonly string[],
): Hit[] {
  const def = typeof defOrIndex === 'number' ? CHARACTERS[defOrIndex]! : defOrIndex;
  const c = subject(def);
  const { rig } = c;
  const holder = new THREE.Group();
  holder.position.set(...seatToWorld(def.seat, [def.seatOffsetX ?? 0, 0, SEAT_Z]));
  holder.rotation.y = seatYaw(def.seat) + Math.PI;
  holder.add(rig.root);
  const clips = buildClipLibrary(rig, postureFor(def, production), tableContactEnv(def));
  const obstacles = obstaclesFor(def.seat);
  // Only vertices dominated by arm/hand bones (legs are under the table by design).
  const verts: { mesh: THREE.SkinnedMesh; i: number; bone: string }[] = [];
  for (const mesh of c.meshes) {
    const pos = mesh.geometry.getAttribute('position');
    const si = mesh.geometry.getAttribute('skinIndex');
    const sw = mesh.geometry.getAttribute('skinWeight');
    const bones = mesh.skeleton.bones;
    for (let i = 0; i < pos.count; i++) {
      let best = 0;
      let bw = -1;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w > bw) {
          bw = w;
          best = si.getComponent(i, k);
        }
      }
      const name = bones[best]!.name;
      if (ARM_BONE.test(name)) verts.push({ mesh, i, bone: name });
    }
  }
  const mixer = new THREE.AnimationMixer(rig.root);
  const hits: Hit[] = [];
  const v = new THREE.Vector3();
  const local = (o: THREE.Object3D) => fmt(rig.root.worldToLocal(o.getWorldPosition(new THREE.Vector3())));
  for (const name of ANIMATION_NAMES) {
    if (name === 'breathing' || (clipFilter && !clipFilter.includes(name))) continue;
    const clip = clips.get(name)!;
    mixer.stopAllAction();
    const action = mixer.clipAction(clip);
    action.play();
    const steps = 24;
    const sampleTimes = times ? times(clip) : Array.from({ length: steps + 1 }, (_, s) => (clip.duration * s) / steps);
    for (const ts of sampleTimes) {
      // Sample just inside the end: at exactly t = duration a repeating action wraps to t = 0.
      const t = Math.min(ts, clip.duration - 1e-4);
      action.time = t;
      mixer.update(0);
      holder.updateMatrixWorld(true);
      let worst: Hit | null = null;
      for (const { mesh, i, bone } of verts) {
        v.fromBufferAttribute(mesh.geometry.getAttribute('position') as THREE.BufferAttribute, i);
        mesh.applyBoneTransform(i, v);
        v.applyMatrix4(mesh.matrixWorld);
        for (const b of obstacles) {
          const d = depthInside(b, v);
          if (d > tolerance && (!worst || d > worst.depth)) {
            const side = bone.endsWith('L') ? 'L' : 'R';
            worst = {
              clip: name,
              t: +t.toFixed(2),
              what: b.label,
              bone,
              depth: +d.toFixed(4),
              at: fmt(rig.root.worldToLocal(v.clone())) + ' elbow' + local(rig.bones[`LowerArm_${side}`]) + ' wrist' + local(rig.bones[`Hand_${side}`]),
            };
          }
        }
      }
      if (worst) hits.push(worst);
    }
    mixer.uncacheAction(clip);
  }
  c.dispose();
  return hits;
}

/** Logs the worst hit per clip (for diagnosing a failing scan). */
export function reportHits(id: string, hits: readonly Hit[]): void {
  if (!hits.length) return;
  const worst = new Map<string, Hit>();
  for (const h of hits) if ((worst.get(h.clip)?.depth ?? 0) < h.depth) worst.set(h.clip, h);
  console.log(`[${id}]`, [...worst.values()].map((h) => `${h.clip}@${h.t}:${h.what}/${h.bone}=${(h.depth * 1000).toFixed(1)}mm ${h.at}\n`).join('  '));
}

