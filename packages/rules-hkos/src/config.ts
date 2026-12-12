/** HKOS_V1 configuration (docs/ruleset.md). Values here are rules; product settings live in the server. */
export interface RulesetConfig {
  readonly id: 'HKOS_V1';
  readonly version: string;
  /** R-WIN-4. */
  readonly minFaan: number;
  /** §8 cap, 8–13. */
  readonly maxFaan: number;
  /** R-WALL-2. */
  readonly deadWallSize: number;
  /** R-MATCH-4, 1–4 prevailing-wind rounds. */
  readonly rounds: 1 | 2 | 3 | 4;
  /** R-PTS-1. */
  readonly pointSchedule: 'half' | 'full';
  /** R-WIN-4: whether bonus-tile faan counts toward the minimum. */
  readonly bonusCountsTowardMinimum: boolean;
}

export const HKOS_V1: RulesetConfig = Object.freeze({
  id: 'HKOS_V1',
  version: '1.0.0',
  minFaan: 3,
  maxFaan: 10,
  deadWallSize: 14,
  rounds: 4,
  pointSchedule: 'half',
  bonusCountsTowardMinimum: false,
});

export function validateConfig(c: RulesetConfig): string[] {
  const errors: string[] = [];
  if (c.id !== 'HKOS_V1') errors.push('id must be HKOS_V1');
  if (!(c.maxFaan >= 8 && c.maxFaan <= 13)) errors.push('maxFaan must be 8–13');
  if (!(c.minFaan >= 0 && c.minFaan <= c.maxFaan)) errors.push('minFaan must be 0–maxFaan');
  if (!(c.deadWallSize >= 0 && c.deadWallSize <= 20)) errors.push('deadWallSize must be 0–20');
  if (![1, 2, 3, 4].includes(c.rounds)) errors.push('rounds must be 1–4');
  return errors;
}
