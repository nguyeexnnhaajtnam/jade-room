/**
 * Production character asset checks (Phase 03B): every character GLB in the roster, loaded
 * through the same three.js GLTFLoader + rig mapping the game uses, must
 *   - follow the skeleton contract (names, hierarchy, identity rest, facing, sides)
 *   - pose every finger joint (optional ring / little / tip joints included) from explicit hand poses
 *   - bake every clip, with arms and hands clear of the table and tiles at all four seats
 *   - sit on the chair (not float above it, not sink into it or the backrest), feet on the floor
 * and the four must be four different people, not one body re-dressed.
 * Meshopt geometry is decoded by gltf-transform; KTX2 textures are dropped (not needed for
 * geometry and not decodable without a GPU), so the loader sees plain glTF.
 */
import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildClipLibrary } from '../animation/clipLibrary';
import { ANIMATION_NAMES } from '../animation/clipNames';
import { AssetErrorBoundary } from '../characters/CharacterSlot';
import { CHARACTERS, characterById, placeCharacter, postureFor } from '../characters/definitions';
import { rigFromScene } from '../characters/gltfRig';
import { FINGER_FOLLOWERS, OPTIONAL_BONE_NAMES } from '../characters/rigMapping';
import { HAND_POSES, handRotations, scaleHand } from '../animation/handPoses';
import { BONE_NAMES, BONE_PARENTS } from '../characters/skeleton';
import { tableContactEnv } from '../characters/tableContacts';
import { reportHits, scanCharacter } from './collisionScan';
import { CAST, castPath, loadPlainGltf, seatedVertices, SEAT_TOP, subjectFrom } from './glbSubject';

const loaded = new Map(CAST.map((c) => [c.id, loadPlainGltf(castPath(c.file))]));

for (const { id, file } of CAST) {
  const def = characterById(id)!;
  const gltfPromise = loaded.get(id)!;

  describe(`${def.displayName} production asset`, () => {
    it('is wired into the roster and within its size budget', () => {
      expect(def.glbUrl).toMatch(new RegExp(`assets/characters/${file.replace('.', '\\.')}$`));
      expect(def.asset.status).toBe('production');
      expect(statSync(castPath(file)).size).toBeLessThan(5 * 1024 * 1024);
    });

    it('follows the skeleton contract', async () => {
      const gltf = await gltfPromise;
      const { rig, missing, skinned } = rigFromScene(gltf.scene);
      expect(missing).toEqual([]);
      expect(rig).not.toBeNull();
      for (const name of BONE_NAMES) {
        const bone = rig!.bones[name];
        expect(bone.quaternion.angleTo(new THREE.Quaternion()), `${name} rest rotation`).toBeLessThan(1e-3);
        const parent = BONE_PARENTS[name];
        if (parent) expect(bone.parent?.name, `${name} parent`).toBe(parent);
        else expect(BONE_NAMES).not.toContain(bone.parent?.name);
      }
      for (const name of OPTIONAL_BONE_NAMES) {
        const bone = rig!.followers?.[name]?.bone;
        expect(bone, name).toBeDefined();
        expect(bone!.quaternion.angleTo(new THREE.Quaternion()), `${name} rest rotation`).toBeLessThan(1e-3);
      }
      gltf.scene.updateMatrixWorld(true);
      const w = (n: (typeof BONE_NAMES)[number]) => rig!.bones[n].getWorldPosition(new THREE.Vector3());
      // Faces +Z, character's left is +X, arms hang down at bind.
      expect(w('Toe_L').z).toBeGreaterThan(w('Foot_L').z + 0.05);
      expect(w('UpperArm_L').x).toBeGreaterThan(0.1);
      expect(w('UpperArm_R').x).toBeLessThan(-0.1);
      expect(w('Hand_L').y).toBeLessThan(w('LowerArm_L').y - 0.2);
      expect(w('Head').y).toBeGreaterThan(1.3);
      // Hand convention: fingers point down, thumb toward the front.
      expect(w('Index1_L').y).toBeLessThan(w('Hand_L').y);
      expect(w('Thumb1_L').z).toBeGreaterThan(w('Hand_L').z);
      // Skin, clothing and hair are separate skinned meshes on one skeleton.
      expect(skinned.length).toBe(3);
      for (const m of skinned) expect(m.skeleton.bones.length).toBe(52);
      // Every vertex is weighted and its weights sum to one.
      for (const m of skinned) {
        const sw = m.geometry.getAttribute('skinWeight');
        for (let i = 0; i < sw.count; i++) {
          const sum = sw.getX(i) + sw.getY(i) + sw.getZ(i) + sw.getW(i);
          if (Math.abs(sum - 1) > 0.01) throw new Error(`${m.name} vertex ${i}: weights sum to ${sum}`);
        }
      }
    });

    it('bakes every clip and poses every finger joint from explicit hand poses', async () => {
      const gltf = await gltfPromise;
      const { rig } = rigFromScene(cloneSkinned(gltf.scene));
      const posture = postureFor(def, true);
      const clips = buildClipLibrary(rig!, posture, tableContactEnv(def));
      for (const name of ANIMATION_NAMES) expect(clips.get(name), name).toBeDefined();
      const idle = clips.get('idle')!;
      const tracks = new Set(idle.tracks.map((t) => t.name));
      for (const name of BONE_NAMES) expect(tracks.has(`${name}.quaternion`), name).toBe(true);
      // Every optional finger joint (ring, little, fingertips) is animated, and at rest it holds
      // exactly the authored resting hand pose of this character (animation/handPoses.ts).
      const restKey = (bone: string) => {
        const t = idle.tracks.find((x) => x.name === `${bone}.quaternion`);
        expect(t, bone).toBeDefined();
        return new THREE.Quaternion().fromArray(t!.values, 0);
      };
      for (const side of ['L', 'R'] as const) {
        const pose = scaleHand(HAND_POSES[(side === 'L' ? posture.restHandL : posture.restHandR) ?? 'restTable'], posture.restHandFlex ?? 1);
        for (const [bone, e] of Object.entries(handRotations(side, pose))) {
          if (!(bone in FINGER_FOLLOWERS) && !(BONE_NAMES as readonly string[]).includes(bone)) continue;
          const want = new THREE.Quaternion().setFromEuler(new THREE.Euler(...(e.map((v) => (v * Math.PI) / 180) as [number, number, number]), 'XYZ'));
          expect(restKey(bone).angleTo(want), bone).toBeLessThan(1e-3);
        }
        // A natural resting hand curls progressively from the index to the little finger.
        expect(restKey(`Pinky1_${side}`).angleTo(new THREE.Quaternion()), side).toBeGreaterThan(restKey(`Index1_${side}`).angleTo(new THREE.Quaternion()));
      }
      // Holding a tile: the thumb is rolled round toward the fingertips (opposition), which the
      // old single-angle curl never did.
      const discard = clips.get('discard')!;
      const th = discard.tracks.find((x) => x.name === 'Thumb1_R.quaternion')!;
      const i = th.times.findIndex((t) => Math.abs(t - 0.3) < 1e-6);
      expect(i, 'pinch key').toBeGreaterThanOrEqual(0);
      const twist = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().fromArray(th.values, i * 4), 'XYZ');
      expect(Math.abs(twist.y), 'thumb opposition roll').toBeGreaterThan((30 * Math.PI) / 180);
    });

    it('sits on the chair with feet on the floor, without sinking into the seat or backrest', async () => {
      const gltf = await gltfPromise;
      const root = cloneSkinned(gltf.scene);
      const { rig, skinned } = rigFromScene(root);
      const clips = buildClipLibrary(rig!, postureFor(def, true), tableContactEnv(def));
      const mixer = new THREE.AnimationMixer(root);
      mixer.clipAction(clips.get('idle')!).play();
      mixer.update(0);
      const seat = new THREE.Box3(new THREE.Vector3(-0.2, 0.4025, -0.19), new THREE.Vector3(0.2, SEAT_TOP, 0.21));
      const back = new THREE.Box3(new THREE.Vector3(-0.21, 0.63, -0.215), new THREE.Vector3(0.21, 0.92, -0.185));
      let lowest = Infinity;
      let seatDepth = 0;
      let backDepth = 0;
      let floor = Infinity;
      seatedVertices(root, skinned, (v) => {
        if (Math.abs(v.x) < 0.2 && v.z > -0.15 && v.z < 0.15) lowest = Math.min(lowest, v.y);
        if (seat.containsPoint(v)) seatDepth = Math.max(seatDepth, SEAT_TOP - v.y);
        if (back.containsPoint(v)) backDepth = Math.max(backDepth, v.z - back.min.z);
        floor = Math.min(floor, v.y);
      });
      console.log(
        `[${file} seated] lowest ${lowest.toFixed(3)} m, seat sink ${(seatDepth * 1000).toFixed(1)} mm, backrest ${(backDepth * 1000).toFixed(1)} mm, sole ${(floor * 1000).toFixed(1)} mm`,
      );
      // Soft tissue and cloth compress a little on a vinyl seat; more than 2.5 cm reads as sinking.
      expect(seatDepth).toBeLessThan(0.025);
      expect(lowest).toBeLessThan(SEAT_TOP + 0.015);
      expect(backDepth).toBeLessThan(0.01);
      // Shoes rest on the floor: at most 1 cm through it, at most 2.5 cm above it.
      expect(floor).toBeGreaterThan(-0.01);
      expect(floor).toBeLessThan(0.025);
    });

    // The production body is checked at all four visual seats (offset and centred chairs).
    for (const seat of [0, 1, 2, 3] as const) {
      it(`keeps arms and hands out of the table and tiles at visual seat ${seat}`, async () => {
        const gltf = await gltfPromise;
        const placed = placeCharacter(def, seat);
        const hits = scanCharacter(placed, 0.002, subjectFrom(gltf), true);
        reportHits(`${file}@${seat}`, hits);
        expect(hits).toEqual([]);
      }, 180_000);
    }
  });
}

describe('production cast', () => {
  it('is four different people, not one body re-dressed', async () => {
    const metrics = [];
    for (const { id } of CAST) {
      const gltf = await loaded.get(id)!;
      const { rig, skinned } = rigFromScene(cloneSkinned(gltf.scene));
      rig!.bones.Hips.parent!.updateMatrixWorld(true);
      const w = (n: (typeof BONE_NAMES)[number]) => rig!.bones[n].getWorldPosition(new THREE.Vector3());
      metrics.push({
        id,
        head: w('Head').y,
        shoulders: w('UpperArm_L').x - w('UpperArm_R').x,
        hips: w('UpperLeg_L').x - w('UpperLeg_R').x,
        verts: skinned.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0),
      });
    }
    console.log('[cast]', metrics.map((m) => `${m.id}: head ${m.head.toFixed(3)} shoulders ${m.shoulders.toFixed(3)} hips ${m.hips.toFixed(3)} verts ${m.verts}`).join(' | '));
    for (let a = 0; a < metrics.length; a++) {
      for (let b = a + 1; b < metrics.length; b++) {
        const A = metrics[a]!;
        const B = metrics[b]!;
        const differs = Math.abs(A.head - B.head) > 0.02 || Math.abs(A.shoulders - B.shoulders) > 0.015 || Math.abs(A.hips - B.hips) > 0.015;
        expect(differs, `${A.id} vs ${B.id} skeleton proportions`).toBe(true);
        expect(A.verts, `${A.id} vs ${B.id} meshes`).not.toBe(B.verts);
      }
    }
  });

  it('covers the whole roster', () => {
    expect(new Set(CAST.map((c) => c.id))).toEqual(new Set(CHARACTERS.map((c) => c.id)));
  });

  it('falls back to the placeholder when a production asset fails to load', () => {
    expect(AssetErrorBoundary.getDerivedStateFromError()).toEqual({ failed: true });
  });
});
