/** Imperative registry of live character rigs (for HUD, debugging and future IK). */
import type * as THREE from 'three';
import type { CharacterAnimator } from '../animation/CharacterAnimator';
import type { AttachmentPoints } from '../animation/ik';
import type { Seat } from '@jade/shared';

export interface LiveRig {
  readonly id: string;
  readonly animator: CharacterAnimator;
  readonly attachments: AttachmentPoints | null;
  readonly head: THREE.Object3D | null;
  readonly rightHand: THREE.Object3D | null;
  readonly stats: { triangles: number; bones: number; materials: number } | null;
  readonly placeholder: boolean;
}

const rigs = new Map<Seat, LiveRig>();

export function registerRig(seat: Seat, rig: LiveRig): void {
  rigs.set(seat, rig);
}
export function unregisterRig(seat: Seat): void {
  rigs.delete(seat);
}
export function getRig(seat: Seat): LiveRig | undefined {
  return rigs.get(seat);
}
export function allRigs(): ReadonlyMap<Seat, LiveRig> {
  return rigs;
}
