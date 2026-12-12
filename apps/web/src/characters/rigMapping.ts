/**
 * Optional bones a production GLB may carry beyond the 34-bone contract (skeleton.ts),
 * and how the runtime drives them.
 *
 * Bone renaming happens offline, in the asset pipeline: tools/asset-pipeline/config/
 * bone_map.<rig>.json maps each source bone explicitly, and the build fails on an unmapped
 * bone. What arrives here already uses contract names. The pipeline also guarantees that
 * every rest rotation is identity, which is what makes copying a local rotation from one
 * finger joint to another meaningful (validated by tools/asset-pipeline/validate.mjs and
 * tests/characterAsset.test.ts).
 *
 * The procedural clips only author the contract's two-joint index/middle/thumb chains.
 * The extra joints follow a driver so the ring and little fingers curl with the hand
 * instead of staying rigidly straight.
 */
import type { BoneName } from './skeleton';

type Base =
  | 'Thumb3'
  | 'Index3'
  | 'Middle3'
  | 'Ring1'
  | 'Ring2'
  | 'Ring3'
  | 'Pinky1'
  | 'Pinky2'
  | 'Pinky3';

const FOLLOW: Record<Base, string> = {
  Thumb3: 'Thumb2',
  Index3: 'Index2',
  Middle3: 'Middle2',
  Ring1: 'Middle1',
  Ring2: 'Middle2',
  Ring3: 'Middle2',
  Pinky1: 'Middle1',
  Pinky2: 'Middle2',
  Pinky3: 'Middle2',
};

/** Optional bone name -> the contract bone whose local rotation it copies. */
export const FINGER_FOLLOWERS: Readonly<Record<string, BoneName>> = Object.fromEntries(
  (['L', 'R'] as const).flatMap((side) =>
    (Object.entries(FOLLOW) as [Base, string][]).map(([bone, driver]) => [`${bone}_${side}`, `${driver}_${side}` as BoneName]),
  ),
);

/**
 * Share of the driver's rotation a follower takes (slerp from identity). Fingertip joints bend
 * less than the middle joints in a relaxed hand; ring and little fingers follow the middle
 * finger fully at the base.
 */
export const FOLLOWER_WEIGHT: Readonly<Record<string, number>> = Object.fromEntries(
  Object.keys(FINGER_FOLLOWERS).map((name) => [name, /^(Thumb|Index|Middle|Ring|Pinky)3_/.test(name) ? 0.7 : 1]),
);

export const OPTIONAL_BONE_NAMES: readonly string[] = Object.keys(FINGER_FOLLOWERS);

/** Optional bones that belong to an arm, for contact probes (thumb/fingers of either hand). */
export function isOptionalArmBone(name: string, side: 'L' | 'R'): boolean {
  return name.endsWith(`_${side}`) && name in FINGER_FOLLOWERS;
}
