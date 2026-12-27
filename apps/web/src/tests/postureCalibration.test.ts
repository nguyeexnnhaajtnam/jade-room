/**
 * Posture calibration for production GLBs (not a regression test: runs only with
 * JADE_CALIBRATE=1). For each cast member it measures the skeleton and searches the seated hip
 * height that rests the body on the chair with a little cushion compression, and prints the
 * `glbPosture` values to put in characters/definitions.ts:
 *   hipHalf  thigh joints' half spacing
 *   height   scale for the ankle target (basePose puts the ankle at 0.085 * height)
 *   hipsZ    forward offset on the seat (shorter legs sit further forward)
 *   footZ    hipsZ + thigh length (shin vertical under the knee)
 *   hipsY    seated Hips height giving at most 15 mm seat compression
 */
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { buildClipLibrary } from '../animation/clipLibrary';
import { characterById, postureFor } from '../characters/definitions';
import { rigFromScene } from '../characters/gltfRig';
import { tableContactEnv } from '../characters/tableContacts';
import { QUATERNIUS_CAST } from '../characters/quaterniusCast';
import { CAST, QUATERNIUS_FILES, castPath, loadPlainGltf, seatedVertices, SEAT_TOP } from './glbSubject';

describe.runIf(process.env.JADE_CALIBRATE)('posture calibration', () => {
  for (const { id, file } of [...CAST, ...QUATERNIUS_FILES]) {
    it(file, async () => {
      const def = file.startsWith('quaternius_') ? QUATERNIUS_CAST.find((c) => c.id === id)! : characterById(id)!;
      const gltf = await loadPlainGltf(castPath(file));
      const rest = rigFromScene(gltf.scene).rig!;
      gltf.scene.updateMatrixWorld(true);
      const w = (n: keyof typeof rest.bones) => rest.bones[n].getWorldPosition(new THREE.Vector3());
      const hipHalf = (w('UpperLeg_L').x - w('UpperLeg_R').x) / 2;
      // ankle above the shoe sole (shoes add a sole and heel under the foot bone)
      const rootBox = new THREE.Box3().setFromObject(gltf.scene);
      const ankle = w('Foot_L').y - rootBox.min.y;
      const thigh = w('UpperLeg_L').distanceTo(w('LowerLeg_L'));
      const shin = w('LowerLeg_L').distanceTo(w('Foot_L'));
      const hipDrop = w('Hips').y - w('UpperLeg_L').y;
      const base = { hipHalf: +hipHalf.toFixed(3), height: +(ankle / 0.085).toFixed(3) };
      const sinkAt = (hipsY: number, hipsZ: number, footZ: number) => {
        const root = cloneSkinned(gltf.scene);
        const { rig, skinned } = rigFromScene(root);
        const posture = { ...postureFor(def, true), ...base, hipsY, hipsZ, footZ };
        const clips = buildClipLibrary(rig!, posture, tableContactEnv(def));
        const mixer = new THREE.AnimationMixer(root);
        mixer.clipAction(clips.get('idle')!).play();
        mixer.update(0);
        let sink = 0;
        let sole = Infinity;
        let back = 0;
        seatedVertices(root, skinned, (v) => {
          if (Math.abs(v.x) < 0.2 && v.z > -0.19 && v.z < 0.21 && v.y < SEAT_TOP && v.y > 0.4025) sink = Math.max(sink, SEAT_TOP - v.y);
          if (Math.abs(v.x) < 0.21 && v.y > 0.63 && v.y < 0.92 && v.z > -0.215 && v.z < -0.185) back = Math.max(back, v.z + 0.215);
          sole = Math.min(sole, v.y);
        });
        if (process.env.JADE_CALIBRATE === 'verbose') console.log(`  hipsY ${hipsY.toFixed(3)} hipsZ ${hipsZ.toFixed(2)} footZ ${footZ.toFixed(2)} sink ${(sink * 1000).toFixed(1)} back ${(back * 1000).toFixed(1)} sole ${sole.toFixed(3)}`);
        return { sink, sole, back };
      };
      // smallest forward offset that seats the body: cushion compression <= 15 mm, no backrest
      // contact, soles on the floor; feet under the knees
      let best = { hipsY: 0, hipsZ: 0, footZ: 0, sink: 0, sole: 0, back: 0 };
      search: for (let hz = 0; hz <= 0.1001; hz += 0.02) {
        const footZ = +(hz + thigh + 0.02).toFixed(3);
        for (let hy = 0.5; hy <= 0.66; hy += 0.005) {
          const r = sinkAt(hy, hz, footZ);
          if (r.sink <= 0.015 && r.back < 0.005 && r.sole > -0.01 && r.sole < 0.025) {
            best = { hipsY: +hy.toFixed(3), hipsZ: +hz.toFixed(2), footZ, ...r };
            break search;
          }
        }
      }
      console.log(
        `[calibrate ${file}] hipDrop ${hipDrop.toFixed(3)} thigh ${thigh.toFixed(3)} shin ${shin.toFixed(3)} ankle ${ankle.toFixed(3)} -> glbPosture ${JSON.stringify({ ...base, hipsY: best.hipsY, hipsZ: best.hipsZ, footZ: best.footZ })} (sink ${(best.sink * 1000).toFixed(1)} mm, back ${(best.back * 1000).toFixed(1)} mm, sole ${(best.sole * 1000).toFixed(1)} mm)`,
      );
      expect(best.hipsY).toBeGreaterThan(0);
    }, 300_000);
  }
});
