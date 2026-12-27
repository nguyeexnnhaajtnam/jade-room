/**
 * Pure constrained-orbit camera math (no Three.js), unit-tested.
 * Angles in radians. yaw = 0 places the camera on +Z (behind the player),
 * positive yaw swings it toward +X (the player's right shoulder).
 */
import type { CameraMode } from '../stores/settingsStore';

export type V3 = [number, number, number];

export interface OrbitState {
  yaw: number;
  pitch: number;
  distance: number;
}

export interface OrbitLimits {
  readonly target: V3;
  readonly home: OrbitState;
  readonly yaw: readonly [number, number];
  readonly pitch: readonly [number, number];
  readonly distance: readonly [number, number];
  readonly fov: number;
}

export const CAMERA_MODES: Record<CameraMode, OrbitLimits> = {
  // Over the player's right shoulder: sees own hand, all opponents, discards and room.
  shoulder: {
    target: [0.05, 0.89, 0.1],
    home: { yaw: 0.53, pitch: 0.6, distance: 1.06 },
    yaw: [0.2, 0.85],
    pitch: [0.38, 0.9],
    distance: [0.8, 1.6],
    fov: 54,
  },
  // Seated eye position. Yaw and pitch rotate the view around this fixed point.
  firstPerson: {
    target: [-0.04, 1.23, 0.8],
    home: { yaw: 0, pitch: 0.45, distance: 1 },
    yaw: [-0.55, 0.55],
    pitch: [0.1, 0.95],
    // First person uses distance as a lens zoom factor, with a fixed eye position.
    distance: [0.62, 1],
    fov: 60,
  },
  // Elevated tactical view of the whole table.
  tactical: {
    // Stays below the pendant lamp (y ≈ 2.05) so the shade never blocks the view.
    target: [0, 0.76, 0.0],
    home: { yaw: 0, pitch: 1.12, distance: 1.18 },
    yaw: [-0.6, 0.6],
    pitch: [0.9, 1.3],
    distance: [0.95, 1.3],
    fov: 50,
  },
};

const clamp = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));

export function clampOrbit(s: OrbitState, l: OrbitLimits): OrbitState {
  return { yaw: clamp(s.yaw, l.yaw), pitch: clamp(s.pitch, l.pitch), distance: clamp(s.distance, l.distance) };
}

export function orbitPosition(target: V3, s: OrbitState): V3 {
  const cp = Math.cos(s.pitch);
  return [target[0] + s.distance * Math.sin(s.yaw) * cp, target[1] + s.distance * Math.sin(s.pitch), target[2] + s.distance * Math.cos(s.yaw) * cp];
}

/** Frame-rate independent exponential smoothing factor. */
export function damp(current: number, target: number, lambda: number, dt: number): number {
  return target + (current - target) * Math.exp(-lambda * dt);
}

/** Ray–sphere test for the segment from `a` to `b` (used for player-occlusion fading). */
export function segmentHitsSphere(a: V3, b: V3, center: V3, radius: number): boolean {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const f: V3 = [a[0] - center[0], a[1] - center[1], a[2] - center[2]];
  const aa = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const bb = 2 * (f[0] * d[0] + f[1] * d[1] + f[2] * d[2]);
  const cc = f[0] * f[0] + f[1] * f[1] + f[2] * f[2] - radius * radius;
  const disc = bb * bb - 4 * aa * cc;
  if (disc < 0) return false;
  const sq = Math.sqrt(disc);
  const t1 = (-bb - sq) / (2 * aa);
  const t2 = (-bb + sq) / (2 * aa);
  return (t1 >= 0 && t1 <= 1) || (t2 >= 0 && t2 <= 1) || (t1 < 0 && t2 > 1);
}
