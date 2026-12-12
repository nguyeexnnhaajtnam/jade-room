/**
 * Baked clips depend only on the character definition and its chair (the table is
 * four-fold symmetric), so they are baked once per (character, chair offset) and shared.
 * AnimationClips bind to bones by name, so one clip set serves every instance.
 */
import type * as THREE from 'three';
import { buildClipLibrary } from '../animation/clipLibrary';
import type { AnimationName } from '../animation/clipNames';
import type { RigBones } from '../animation/poseBaker';
import { postureFor, type CharacterDefinition } from './definitions';
import { tableContactEnv } from './tableContacts';

const cache = new Map<string, Map<AnimationName, THREE.AnimationClip>>();

export function placeholderClips(def: CharacterDefinition, rig: RigBones): Map<AnimationName, THREE.AnimationClip> {
  const key = `${def.id}|${def.seatOffsetX ?? 0}`;
  let clips = cache.get(key);
  if (!clips) {
    clips = buildClipLibrary(rig, def.posture, tableContactEnv(def));
    cache.set(key, clips);
  }
  return clips;
}

/** Production GLB clips: same cache, keyed additionally by the asset URL. */
export function glbClips(def: CharacterDefinition, url: string, rig: RigBones): Map<AnimationName, THREE.AnimationClip> {
  const key = `glb|${url}|${def.id}|${def.seatOffsetX ?? 0}`;
  let clips = cache.get(key);
  if (!clips) {
    clips = buildClipLibrary(rig, postureFor(def, true), tableContactEnv(def));
    cache.set(key, clips);
  }
  return clips;
}
