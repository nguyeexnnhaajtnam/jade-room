/**
 * Loads a production character GLB in Node the way the game does (three.js GLTFLoader), for
 * tests. Meshopt geometry is decoded by gltf-transform first; KTX2 textures are dropped (not
 * needed for geometry, and not decodable without a GPU).
 */
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import type { CharacterDefinition } from '../characters/definitions';
import { rigFromScene } from '../characters/gltfRig';
import type { ScanSubject } from './collisionScan';

export async function loadPlainGltf(path: string): Promise<GLTF> {
  await MeshoptDecoder.ready;
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
  const doc = await io.read(path);
  for (const t of doc.getRoot().listTextures()) t.dispose();
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    if (ext.extensionName === 'EXT_meshopt_compression' || ext.extensionName === 'KHR_texture_basisu') ext.dispose();
  }
  const bin = await io.writeBinary(doc);
  const buf = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer;
  return new Promise((resolve, reject) => new GLTFLoader().parse(buf, '', resolve, reject));
}

/** A fresh clone of the GLB per scan, rigged through the runtime mapping. */
export function subjectFrom(gltf: GLTF): (def: CharacterDefinition) => ScanSubject {
  return () => {
    const root = cloneSkinned(gltf.scene);
    const { rig, skinned } = rigFromScene(root);
    if (!rig) throw new Error('GLB does not follow the skeleton contract');
    return { rig, meshes: skinned, dispose: () => undefined };
  };
}

/** Roster id -> optimized GLB under apps/web/public/assets/characters. */
export const CAST = [
  { id: 'youngster', file: 'ah_kit.glb' },
  { id: 'uncle', file: 'uncle_wah.glb' },
  { id: 'lady', file: 'madam_lin.glb' },
  { id: 'boss', file: 'mr_cheung.glb' },
] as const;

/** The opt-in Quaternius versions (characters/quaterniusCast.ts). */
export const QUATERNIUS_FILES = CAST.map((c) => ({ id: c.id, file: `quaternius_${c.file}` }));

export const castPath = (file: string) => fileURLToPath(new URL(`../../public/assets/characters/${file}`, import.meta.url));

/** Chair seat top in character space (environment/Room.tsx: 0.46 m). */
export const SEAT_TOP = 0.4595;

/** Visits every skinned vertex in world space at the current pose. */
export function seatedVertices(root: THREE.Object3D, skinned: readonly THREE.SkinnedMesh[], visit: (v: THREE.Vector3) => void) {
  root.updateMatrixWorld(true);
  const v = new THREE.Vector3();
  for (const mesh of skinned) {
    const pos = mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos as THREE.BufferAttribute, i);
      mesh.applyBoneTransform(i, v);
      v.applyMatrix4(mesh.matrixWorld);
      visit(v);
    }
  }
}
