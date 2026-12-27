/**
 * The opt-in Quaternius cast meets the same requirements as the default cast: skeleton contract,
 * every clip bakes, seated on the chair with feet on the floor, arms and hands clear of the table
 * and tiles at all four visual seats.
 */
import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildClipLibrary } from '../animation/clipLibrary';
import { ANIMATION_NAMES } from '../animation/clipNames';
import { CHARACTERS, placeCharacter, postureFor } from '../characters/definitions';
import { rigFromScene } from '../characters/gltfRig';
import { QUATERNIUS_CAST } from '../characters/quaterniusCast';
import { BONE_NAMES } from '../characters/skeleton';
import { tableContactEnv } from '../characters/tableContacts';
import { reportHits, scanCharacter } from './collisionScan';
import { castPath, loadPlainGltf, QUATERNIUS_FILES, seatedVertices, SEAT_TOP, subjectFrom } from './glbSubject';

it('covers the whole roster', () => {
  expect(QUATERNIUS_CAST.map((c) => c.id).sort()).toEqual(CHARACTERS.map((c) => c.id).sort());
});

describe.each(QUATERNIUS_FILES)('$file', ({ id, file }) => {
  const def = QUATERNIUS_CAST.find((c) => c.id === id)!;
  const loaded = loadPlainGltf(castPath(file));

  it('is wired, within budget, and follows the skeleton contract', async () => {
    expect(def.glbUrl!.endsWith(`assets/characters/${file}`)).toBe(true);
    expect(statSync(castPath(file)).size).toBeLessThan(5 * 1024 * 1024);
    const { rig, missing, skinned } = rigFromScene((await loaded).scene);
    expect(missing).toEqual([]);
    for (const name of BONE_NAMES) expect(rig!.bones[name].quaternion.angleTo(new THREE.Quaternion()), name).toBeLessThan(1e-3);
    for (const m of skinned) {
      expect(m.skeleton.bones.length).toBe(52);
      const w = m.geometry.getAttribute('skinWeight');
      for (let i = 0; i < w.count; i++) {
        if (Math.abs(w.getX(i) + w.getY(i) + w.getZ(i) + w.getW(i) - 1) > 0.01) throw new Error(`${m.name} vertex ${i}: weights do not sum to 1`);
      }
    }
  });

  it('bakes every clip and sits on the chair with feet on the floor', async () => {
    const root = cloneSkinned((await loaded).scene);
    const { rig, skinned } = rigFromScene(root);
    const clips = buildClipLibrary(rig!, postureFor(def, true), tableContactEnv(def));
    for (const name of ANIMATION_NAMES) expect(clips.get(name), name).toBeDefined();
    const mixer = new THREE.AnimationMixer(root);
    mixer.clipAction(clips.get('idle')!).play();
    mixer.update(0);
    let sink = 0;
    let lowest = Infinity;
    let back = 0;
    let floor = Infinity;
    seatedVertices(root, skinned, (v) => {
      if (Math.abs(v.x) < 0.2 && v.z > -0.15 && v.z < 0.15) lowest = Math.min(lowest, v.y);
      if (Math.abs(v.x) < 0.2 && v.z > -0.19 && v.z < 0.21 && v.y < SEAT_TOP && v.y > 0.4025) sink = Math.max(sink, SEAT_TOP - v.y);
      if (Math.abs(v.x) < 0.21 && v.y > 0.63 && v.y < 0.92 && v.z > -0.215 && v.z < -0.185) back = Math.max(back, v.z + 0.215);
      floor = Math.min(floor, v.y);
    });
    expect(sink).toBeLessThan(0.025);
    expect(lowest).toBeLessThan(SEAT_TOP + 0.015);
    expect(back).toBeLessThan(0.01);
    expect(floor).toBeGreaterThan(-0.01);
    expect(floor).toBeLessThan(0.025);
  });

  it.each([0, 1, 2, 3] as const)('keeps arms and hands out of the table and tiles at visual seat %i', async (seat) => {
    const hits = scanCharacter(placeCharacter(def, seat), 0.002, subjectFrom(await loaded), true);
    reportHits(`${file}@${seat}`, hits);
    expect(hits).toEqual([]);
  }, 180_000);
});
