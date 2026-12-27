/**
 * The Quaternius cast: the same four characters rebuilt on Quaternius' CC0 Universal Base
 * Characters (tools/asset-pipeline/blender/build_quaternius_cast.py). Localhost only, on by
 * default there (`?quaternius=0` turns it off). Automated browsers (e2e, capture scripts) keep the
 * default cast unless they pass `?quaternius`.
 */
import { characterById, placeCharacter, type CharacterDefinition } from './definitions';
import type { Posture } from '../animation/clipLibrary';

/** These two have longer arms: the resting hand sits 15 mm higher and back, so that the fingers clear the rim on the way back from a discard. */
function restHand(id: string): Posture['restR'] {
  const base = characterById(id)!.posture.restR;
  return { ...base, target: [base.target[0], 0.815, 0.15] };
}

/** Calibrated from each GLB's own skeleton by tests/postureCalibration.test.ts (JADE_CALIBRATE=1). */
const CAST: Readonly<Record<string, { readonly file: string; readonly posture: Partial<Posture> }>> = {
  youngster: { file: 'quaternius_ah_kit.glb', posture: { hipsY: 0.515, hipsZ: 0, hipHalf: 0.11, height: 1.018, footZ: 0.432, restR: restHand('youngster') } },
  uncle: { file: 'quaternius_uncle_wah.glb', posture: { hipsY: 0.55, hipsZ: 0, hipHalf: 0.105, height: 1.099, footZ: 0.412 } },
  lady: { file: 'quaternius_madam_lin.glb', posture: { hipsY: 0.515, hipsZ: 0, hipHalf: 0.099, height: 0.848, footZ: 0.405 } },
  boss: { file: 'quaternius_mr_cheung.glb', posture: { hipsY: 0.535, hipsZ: 0, hipHalf: 0.113, height: 0.995, footZ: 0.442, restR: restHand('boss') } },
};

export const QUATERNIUS_CAST: readonly CharacterDefinition[] = Object.entries(CAST).map(([id, { file, posture }]) => ({
  ...characterById(id)!,
  glbUrl: `${import.meta.env.BASE_URL}assets/characters/${file}`,
  glbPosture: posture,
  asset: {
    status: 'production',
    source: 'Quaternius Universal Base Characters (Standard), reshaped and dressed by tools/asset-pipeline/blender/build_quaternius_cast.py',
    license: 'CC0 1.0 (body, textures); the men wear the default cast\'s clothes under the licences listed for each in docs/ASSET_LICENSES.md',
  },
}));

export const QUATERNIUS_ON: boolean =
  typeof location !== 'undefined' &&
  ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname) &&
  (new URLSearchParams(location.search).get('quaternius') ?? (navigator.webdriver ? '0' : '1')) !== '0';

/** The Quaternius version of a character, at the same visual seat, when the switch is on. */
export function withQuaternius(def: CharacterDefinition, placed = true): CharacterDefinition {
  const q = QUATERNIUS_ON ? QUATERNIUS_CAST.find((c) => c.id === def.id) : undefined;
  return q ? (placed ? placeCharacter(q, def.seat) : q) : def;
}
