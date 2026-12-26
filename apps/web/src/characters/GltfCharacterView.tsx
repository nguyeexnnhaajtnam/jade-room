/**
 * Production asset path: lazy-loads a rigged GLB (Meshopt geometry + KTX2
 * textures supported), clones it so every seat owns an independent skeleton,
 * and drives it with the same animation controller as the placeholders.
 *
 * Clip resolution order per AnimationName:
 *   1. a clip embedded in the GLB with that exact name
 *   2. the procedural placeholder clip, if the skeleton follows skeleton.ts naming
 *   3. otherwise the clip is reported missing (CharacterAnimator.missing()).
 */
import { useGLTF } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import type { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { glbClips } from './clipCache';
import { prepareCharacterMaterial } from './materialSetup';
import { CharacterAnimator } from '../animation/CharacterAnimator';
import { ANIMATION_NAMES, type AnimationName } from '../animation/clipNames';
import type { CharacterDefinition } from './definitions';
import { registerRig, unregisterRig } from './rigRegistry';
import { rigFromScene } from './gltfRig';
import { useCharacterRuntime } from './useCharacterRuntime';

let ktx2: KTX2Loader | null = null;
function ktx2Loader(gl: THREE.WebGLRenderer): KTX2Loader {
  if (!ktx2) {
    ktx2 = new KTX2Loader().setTranscoderPath(`${import.meta.env.BASE_URL}basis/`).detectSupport(gl);
  }
  return ktx2;
}

export function GltfCharacterView({ def, url }: { def: CharacterDefinition; url: string }) {
  const gl = useThree((s) => s.gl);
  const gltf = useGLTF(url, false, true, (loader) => {
    (loader as unknown as GLTFLoader).setKTX2Loader(ktx2Loader(gl));
  });

  const built = useMemo(() => {
    const root = cloneSkinned(gltf.scene) as THREE.Object3D;
    root.name = def.id;
    const materials: THREE.Material[] = [];
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        const mesh = o as THREE.Mesh;
        mesh.castShadow = true;
        mesh.frustumCulled = false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        mesh.material = Array.isArray(mesh.material) ? mats.map((m) => m.clone()) : mats[0]!.clone();
        const own = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        own.forEach(prepareCharacterMaterial);
        materials.push(...own);
      }
    });
    const { rig, bones: found, skinned, missing } = rigFromScene(root);
    const clips = new Map<AnimationName, THREE.AnimationClip>();
    if (rig) {
      const t0 = performance.now();
      for (const [k, v] of glbClips(def, url, rig)) clips.set(k, v);
      // Main-thread clip baking cost (zero when the clip cache already holds this placement).
      performance.measure(`asset:${def.id}:bake`, { start: t0, end: performance.now() });
    } else if (import.meta.env.DEV) {
      console.warn(`[assets] ${def.id}: skeleton does not follow the contract, missing`, missing);
    }
    for (const clip of gltf.animations) {
      if ((ANIMATION_NAMES as readonly string[]).includes(clip.name)) clips.set(clip.name as AnimationName, clip);
    }
    const animator = new CharacterAnimator(root, clips);
    if (import.meta.env.DEV && animator.missing().length) {
      console.info(`[assets] ${def.id}: missing clips`, animator.missing());
    }
    let triangles = 0;
    root.traverse((o) => {
      const g = (o as THREE.Mesh).isMesh ? (o as THREE.Mesh).geometry : null;
      if (g) triangles += (g.index ? g.index.count : g.attributes.position!.count) / 3;
    });
    const stats = { triangles, bones: skinned[0]?.skeleton.bones.length ?? 0, materials: materials.length };
    return { root, animator, materials, stats, bones: found as Record<string, THREE.Object3D | undefined> };
  }, [gltf, def, url]);

  useEffect(() => {
    // Load-time measurement for asset reports: fetch + parse + clip baking up to first mount.
    performance.mark(`asset:${def.id}:ready`);
    built.animator.start();
    registerRig(def.seat, { id: def.id, animator: built.animator, attachments: null, head: built.bones.Head ?? null, rightHand: built.bones.Hand_R ?? null, stats: built.stats, placeholder: false });
    return () => {
      unregisterRig(def.seat);
      built.animator.dispose();
      for (const m of built.materials) m.dispose();
    };
  }, [built, def]);

  useCharacterRuntime(def.seat, built.animator, built.bones, built.materials);
  return <primitive object={built.root} />;
}
