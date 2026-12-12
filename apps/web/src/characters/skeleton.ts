/**
 * Shared character skeleton convention (34 bones). Any external rigged GLB
 * that should reuse the procedural animation clips must use these bone names.
 *
 * Coordinate convention: character faces +Z, up is +Y, character's LEFT is +X.
 * Bind pose: standing, arms hanging straight down, ALL bone local rotations identity.
 */

export const BONE_NAMES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'Shoulder_L',
  'UpperArm_L',
  'LowerArm_L',
  'Hand_L',
  'Thumb1_L',
  'Thumb2_L',
  'Index1_L',
  'Index2_L',
  'Middle1_L',
  'Middle2_L',
  'Shoulder_R',
  'UpperArm_R',
  'LowerArm_R',
  'Hand_R',
  'Thumb1_R',
  'Thumb2_R',
  'Index1_R',
  'Index2_R',
  'Middle1_R',
  'Middle2_R',
  'UpperLeg_L',
  'LowerLeg_L',
  'Foot_L',
  'Toe_L',
  'UpperLeg_R',
  'LowerLeg_R',
  'Foot_R',
  'Toe_R',
] as const;

export type BoneName = (typeof BONE_NAMES)[number];
export type Side = 'L' | 'R';
export type V3 = [number, number, number];

export const BONE_PARENTS: Record<BoneName, BoneName | null> = {
  Hips: null,
  Spine: 'Hips',
  Spine1: 'Spine',
  Spine2: 'Spine1',
  Neck: 'Spine2',
  Head: 'Neck',
  Shoulder_L: 'Spine2',
  UpperArm_L: 'Shoulder_L',
  LowerArm_L: 'UpperArm_L',
  Hand_L: 'LowerArm_L',
  Thumb1_L: 'Hand_L',
  Thumb2_L: 'Thumb1_L',
  Index1_L: 'Hand_L',
  Index2_L: 'Index1_L',
  Middle1_L: 'Hand_L',
  Middle2_L: 'Middle1_L',
  Shoulder_R: 'Spine2',
  UpperArm_R: 'Shoulder_R',
  LowerArm_R: 'UpperArm_R',
  Hand_R: 'LowerArm_R',
  Thumb1_R: 'Hand_R',
  Thumb2_R: 'Thumb1_R',
  Index1_R: 'Hand_R',
  Index2_R: 'Index1_R',
  Middle1_R: 'Hand_R',
  Middle2_R: 'Middle1_R',
  UpperLeg_L: 'Hips',
  LowerLeg_L: 'UpperLeg_L',
  Foot_L: 'LowerLeg_L',
  Toe_L: 'Foot_L',
  UpperLeg_R: 'Hips',
  LowerLeg_R: 'UpperLeg_R',
  Foot_R: 'LowerLeg_R',
  Toe_R: 'Foot_R',
};

export function sided<T extends string>(base: T, side: Side): BoneName {
  return `${base}_${side}` as BoneName;
}

/** Body proportions used to lay out bind-pose joint positions (metres). */
export interface Proportions {
  /** Overall scale applied to all heights (1 = ~1.72 m). */
  readonly height: number;
  /** Half distance between shoulder joints. */
  readonly shoulderHalf: number;
  /** Half distance between hip joints. */
  readonly hipHalf: number;
}

/** World-space bind positions for every bone. */
export function bindPositions(p: Proportions): Record<BoneName, V3> {
  const h = p.height;
  const s = p.shoulderHalf;
  const hip = p.hipHalf;
  const out = {} as Record<BoneName, V3>;
  const y = (v: number) => v * h;
  out.Hips = [0, y(0.95), 0];
  out.Spine = [0, y(1.03), -0.005];
  out.Spine1 = [0, y(1.15), -0.01];
  out.Spine2 = [0, y(1.28), -0.012];
  out.Neck = [0, y(1.45), -0.02];
  out.Head = [0, y(1.535), -0.005];
  for (const side of ['L', 'R'] as const) {
    const sx = side === 'L' ? 1 : -1;
    out[sided('Shoulder', side)] = [sx * 0.03, y(1.415), -0.012];
    out[sided('UpperArm', side)] = [sx * s, y(1.4), -0.02];
    out[sided('LowerArm', side)] = [sx * (s + 0.015), y(1.125), -0.03];
    out[sided('Hand', side)] = [sx * (s + 0.022), y(0.875), -0.02];
    out[sided('Thumb1', side)] = [sx * (s + 0.008), y(0.855), 0.012];
    out[sided('Thumb2', side)] = [sx * (s + 0.004), y(0.818), 0.026];
    out[sided('Index1', side)] = [sx * (s + 0.024), y(0.785), 0.006];
    out[sided('Index2', side)] = [sx * (s + 0.024), y(0.745), 0.008];
    out[sided('Middle1', side)] = [sx * (s + 0.024), y(0.785), -0.026];
    out[sided('Middle2', side)] = [sx * (s + 0.024), y(0.745), -0.026];
    out[sided('UpperLeg', side)] = [sx * hip, y(0.915), 0];
    out[sided('LowerLeg', side)] = [sx * hip, y(0.5), 0.006];
    out[sided('Foot', side)] = [sx * hip, y(0.085), -0.012];
    out[sided('Toe', side)] = [sx * hip, 0.018, 0.115];
  }
  return out;
}
