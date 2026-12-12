/**
 * Turns a loaded character GLB scene into the rig the pose baker works on. Shared by the
 * runtime view (GltfCharacterView) and the asset tests, so both exercise the same mapping.
 *
 * Bones are matched by contract name (skeleton.ts); optional finger joints are matched through
 * FINGER_FOLLOWERS (rigMapping.ts). Renaming from a source rig happens offline in the asset
 * pipeline, where the explicit bone map and the rest pose are validated.
 */
import * as THREE from 'three';
import type { RigBones } from '../animation/poseBaker';
import { FINGER_FOLLOWERS, FOLLOWER_WEIGHT } from './rigMapping';
import { BONE_NAMES, type BoneName } from './skeleton';

export interface GltfRig {
  /** Present only when every contract bone was found. */
  readonly rig: RigBones | null;
  readonly bones: Partial<Record<BoneName, THREE.Object3D>>;
  readonly skinned: readonly THREE.SkinnedMesh[];
  readonly missing: readonly BoneName[];
}

export function rigFromScene(root: THREE.Object3D): GltfRig {
  const found: Partial<Record<BoneName, THREE.Object3D>> = {};
  const extra: Record<string, THREE.Object3D> = {};
  const skinned: THREE.SkinnedMesh[] = [];
  root.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) skinned.push(o as THREE.SkinnedMesh);
    if (BONE_NAMES.includes(o.name as BoneName)) found[o.name as BoneName] = o;
    else if (o.name in FINGER_FOLLOWERS) extra[o.name] = o;
  });
  const missing = BONE_NAMES.filter((n) => !found[n]);
  if (missing.length) return { rig: null, bones: found, skinned, missing };
  const bones = found as Record<BoneName, THREE.Object3D>;
  const rig: RigBones = {
    root,
    bones,
    bindPosition: Object.fromEntries(BONE_NAMES.map((n) => [n, bones[n].position.clone()])) as RigBones['bindPosition'],
    bindQuaternion: Object.fromEntries(BONE_NAMES.map((n) => [n, bones[n].quaternion.clone()])) as RigBones['bindQuaternion'],
    ...(skinned[0] ? { mesh: skinned[0], meshes: skinned } : {}),
    followers: Object.fromEntries(Object.entries(extra).map(([name, bone]) => [name, { bone, driver: FINGER_FOLLOWERS[name]!, weight: FOLLOWER_WEIGHT[name] ?? 1 }])),
  };
  return { rig, bones: found, skinned, missing };
}
