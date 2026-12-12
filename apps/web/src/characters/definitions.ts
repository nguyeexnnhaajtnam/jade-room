/**
 * Character roster and the asset-loading contract.
 *
 * Each character points at a production GLB (`glbUrl`, built by tools/asset-pipeline) and
 * keeps the procedural PLACEHOLDER body generated from `appearance` as its fallback, shown
 * while the GLB loads, if it fails to load, or with `?asset=placeholder`.
 */
import type { Seat } from '@jade/shared';
import type { Posture } from '../animation/clipLibrary';
import type { Proportions } from './skeleton';

export type HairStyle = 'sidePart' | 'cropped' | 'chignon' | 'slickBack';
export type Outfit = 'retroShirt' | 'singlet' | 'cheongsam' | 'suit';

export interface Appearance {
  readonly skin: string;
  readonly hair: string;
  readonly hairStyle: HairStyle;
  readonly outfit: Outfit;
  /** Main garment colour. */
  readonly cloth: string;
  /** Secondary garment colour (trousers / shirt under suit). */
  readonly cloth2: string;
  readonly accent: string;
  readonly shoes: string;
  readonly lips: string;
  /** Additional belly depth (m). */
  readonly belly: number;
  readonly feminine: boolean;
  readonly brow: 'neutral' | 'stern' | 'soft';
}

export interface CharacterDefinition {
  readonly id: string;
  readonly displayName: string;
  readonly chineseName: string;
  readonly role: string;
  readonly seat: Seat;
  /** Sideways offset of the chair in seat-local metres (+X = seat's right as seen from the table centre). */
  readonly seatOffsetX?: number;
  readonly proportions: Proportions;
  readonly appearance: Appearance;
  readonly posture: Posture;
  /**
   * Optional production asset. When set, the GLB is lazy-loaded instead of the
   * placeholder. It must follow the bone naming in `skeleton.ts` to reuse the
   * procedural clips, or ship its own clips named after `AnimationName`.
   */
  readonly glbUrl?: string;
  /**
   * Posture overrides that apply only when the production GLB is in use (its skeleton has
   * different hip height / width than the placeholder, which keeps `posture` as fallback).
   */
  readonly glbPosture?: Partial<Posture>;
  /** Asset provenance, shown in docs/dev overlay. */
  readonly asset: { readonly status: 'placeholder' | 'production'; readonly source: string; readonly license: string };
}

export const PLACEHOLDER_ASSET = {
  status: 'placeholder',
  source: 'Procedurally generated at runtime by src/characters/placeholderBuilder.ts',
  license: 'Project source (no third-party asset)',
} as const;

/** Posture for the asset actually shown: production overrides apply only to the GLB. */
export function postureFor(def: CharacterDefinition, production: boolean): Posture {
  return production && def.glbPosture ? { ...def.posture, ...def.glbPosture } : def.posture;
}

export const CHARACTERS: readonly CharacterDefinition[] = [
  {
    id: 'youngster',
    displayName: 'Ah Kit',
    chineseName: '阿傑',
    role: 'The Youngster',
    seat: 0,
    // Sits slightly to his left so the right-shoulder camera has a clearer line to the hand.
    seatOffsetX: -0.08,
    proportions: { height: 1.0, shoulderHalf: 0.185, hipHalf: 0.09 },
    appearance: {
      skin: '#c99a7c',
      hair: '#141210',
      hairStyle: 'sidePart',
      outfit: 'retroShirt',
      cloth: '#e9e4d6',
      cloth2: '#2b2c31',
      accent: '#5a3b24',
      shoes: '#1a1715',
      lips: '#b0705c',
      belly: 0,
      feminine: false,
      brow: 'neutral',
    },
    posture: {
      spineLean: 9,
      headPitch: 16,
      headYaw: 0,
      hipsY: 0.545,
      footSpread: 0.04,
      footZ: 0.4,
      height: 1.0,
      hipHalf: 0.09,
      // Hands rest just behind the table edge, turned inward, so fingers stay in front of the tile row.
      // (Pose baking also clears hands from the table and tiles; see animation/contacts.ts.)
      restL: { target: [0.2, 0.8, 0.165], pole: [0.6, 0.4, -0.4], palm: 'down', yaw: -50, pitch: -4 },
      restR: { target: [-0.29, 0.8, 0.165], pole: [-0.7, 0.4, -0.4], palm: 'down', yaw: 45, pitch: -4 },
    },
    // Built by tools/asset-pipeline (Blender + MPFB 2); see tools/asset-pipeline/README.md and
    // docs/ASSET_LICENSES.md. The cast is awaiting visual approval (Phase 03B).
    glbUrl: `${import.meta.env.BASE_URL}assets/characters/ah_kit.glb`,
    // Calibrated from the GLB's own skeleton by tests/postureCalibration.test.ts (JADE_CALIBRATE=1):
    // thigh spacing, ankle height above the sole, and the seat height/offset that rests the body
    // on the cushion (<= 15 mm compression) with soles on the floor.
    // Long, fully jointed fingers read as clawed at the placeholder's 12° per joint.
    glbPosture: { hipsY: 0.54, hipsZ: 0, hipHalf: 0.106, height: 1.02, footZ: 0.443, fingerCurl: 8 },
    asset: {
      status: 'production',
      source: 'tools/asset-pipeline recipe config/ah_kit.json: MakeHuman base mesh via MPFB 2.0.18, customised and baked in Blender 5.3',
      license: 'CC0 (MakeHuman base, skin, eyes, brows, lashes, hair short02) + CC BY (Elvaerwyn shirt and trousers; Mindfront oxford shoes, CC BY 4.0)',
    },
  },
  {
    id: 'uncle',
    displayName: 'Uncle Wah',
    chineseName: '華叔',
    role: 'The Uncle',
    seat: 1,
    proportions: { height: 0.98, shoulderHalf: 0.19, hipHalf: 0.095 },
    appearance: {
      skin: '#b5866a',
      hair: '#3b3734',
      hairStyle: 'cropped',
      outfit: 'singlet',
      cloth: '#ece9e0',
      cloth2: '#4b4535',
      accent: '#3a2a1c',
      shoes: '#3b2a1e',
      lips: '#a06450',
      belly: 0.045,
      feminine: false,
      brow: 'soft',
    },
    posture: {
      spineLean: -7,
      headPitch: 8,
      headYaw: -6,
      hipsY: 0.54,
      footSpread: 0.1,
      footZ: 0.42,
      height: 0.98,
      hipHalf: 0.095,
      restL: { target: [0.2, 0.63, 0.25], pole: [0.6, 0.3, -0.3], palm: 'down', yaw: -10, pitch: 25 },
      restR: { target: [-0.15, 0.8, 0.17], pole: [-0.6, 0.4, -0.4], palm: 'down', yaw: 50, pitch: -4 },
    },
    glbUrl: `${import.meta.env.BASE_URL}assets/characters/uncle_wah.glb`,
    // Calibrated from the GLB's own skeleton by tests/postureCalibration.test.ts (JADE_CALIBRATE=1):
    // thigh spacing, ankle height above the sole, and the seat height/offset that rests the body
    // on the cushion (<= 15 mm compression) with soles on the floor.
    // Short legs and heavy thighs: he sits forward on the seat so the thighs clear its front edge.
    glbPosture: { hipsY: 0.615, hipsZ: 0.06, hipHalf: 0.104, height: 0.918, footZ: 0.407, fingerCurl: 8 },
    asset: {
      status: 'production',
      source: 'tools/asset-pipeline recipe config/uncle_wah.json: MakeHuman base mesh via MPFB 2.0.18, customised and baked in Blender 5.3',
      license: 'CC0 (MakeHuman base, skin, eyes, brows, lashes, hair short04; MRT wool trousers and cloth shoes) + CC BY 4.0 (Mindfront knitted sweater)',
    },
  },
  {
    id: 'lady',
    displayName: 'Madam Lin',
    chineseName: '林太',
    role: 'The Lady',
    seat: 2,
    proportions: { height: 0.95, shoulderHalf: 0.16, hipHalf: 0.085 },
    appearance: {
      skin: '#dcb69c',
      hair: '#16110f',
      hairStyle: 'chignon',
      outfit: 'cheongsam',
      cloth: '#6b1420',
      cloth2: '#6b1420',
      accent: '#c9a34a',
      shoes: '#120d0c',
      lips: '#9e1f2a',
      belly: 0,
      feminine: true,
      brow: 'soft',
    },
    posture: {
      spineLean: 2,
      headPitch: 6,
      headYaw: 0,
      hipsY: 0.53,
      footSpread: -0.02,
      footZ: 0.38,
      height: 0.95,
      hipHalf: 0.085,
      restL: { target: [0.11, 0.8, 0.175], pole: [0.6, 0.2, -0.4], palm: 'down', yaw: -55, pitch: -4 },
      restR: { target: [-0.12, 0.8, 0.175], pole: [-0.6, 0.2, -0.4], palm: 'down', yaw: 55, pitch: -4 },
    },
    glbUrl: `${import.meta.env.BASE_URL}assets/characters/madam_lin.glb`,
    // Calibrated from the GLB's own skeleton by tests/postureCalibration.test.ts (JADE_CALIBRATE=1):
    // thigh spacing, ankle height above the sole, and the seat height/offset that rests the body
    // on the cushion (<= 15 mm compression) with soles on the floor.
    glbPosture: { hipsY: 0.59, hipsZ: 0.02, hipHalf: 0.09, height: 0.854, footZ: 0.385, fingerCurl: 8 },
    asset: {
      status: 'production',
      source: 'tools/asset-pipeline recipe config/madam_lin.json: MakeHuman base mesh via MPFB 2.0.18; cheongsam and jade bangle generated by the pipeline (garments.py); baked in Blender 5.3',
      license: 'CC0 (MakeHuman base, skin, eyes, brows, lashes; MRT ballet flats) + CC BY (Elvaerwyn 50s updo hair) + project source (generated cheongsam, bangle)',
    },
  },
  {
    id: 'boss',
    displayName: 'Mr. Cheung',
    chineseName: '張生',
    role: 'The Boss',
    seat: 3,
    proportions: { height: 1.01, shoulderHalf: 0.2, hipHalf: 0.095 },
    appearance: {
      skin: '#c29378',
      hair: '#0d0c0c',
      hairStyle: 'slickBack',
      outfit: 'suit',
      cloth: '#1e2027',
      cloth2: '#ece9e2',
      accent: '#6a1a22',
      shoes: '#0c0a0a',
      lips: '#9a6252',
      belly: 0.02,
      feminine: false,
      brow: 'stern',
    },
    posture: {
      spineLean: 3,
      headPitch: 4,
      headYaw: 0,
      hipsY: 0.55,
      footSpread: 0.06,
      footZ: 0.41,
      height: 1.01,
      hipHalf: 0.095,
      restL: { target: [0.12, 0.8, 0.175], pole: [0.6, 0.3, -0.4], palm: 'down', yaw: -55, pitch: -4 },
      restR: { target: [-0.12, 0.8, 0.175], pole: [-0.6, 0.3, -0.4], palm: 'down', yaw: 55, pitch: -4 },
    },
    glbUrl: `${import.meta.env.BASE_URL}assets/characters/mr_cheung.glb`,
    // Calibrated from the GLB's own skeleton by tests/postureCalibration.test.ts (JADE_CALIBRATE=1):
    // thigh spacing, ankle height above the sole, and the seat height/offset that rests the body
    // on the cushion (<= 15 mm compression) with soles on the floor.
    glbPosture: { hipsY: 0.575, hipsZ: 0, hipHalf: 0.113, height: 1.042, footZ: 0.479, fingerCurl: 8 },
    asset: {
      status: 'production',
      source: 'tools/asset-pipeline recipe config/mr_cheung.json: MakeHuman base mesh via MPFB 2.0.18, customised and baked in Blender 5.3',
      license: 'CC0 (MakeHuman base, skin, eyes, brows, lashes, elegant suit) + CC BY (Elvaerwyn grump hair; Mindfront monk-strap shoes, CC BY 4.0)',
    },
  },
];

export function characterForSeat(seat: Seat): CharacterDefinition {
  const c = CHARACTERS.find((d) => d.seat === seat);
  if (!c) throw new Error(`No character for seat ${seat}`);
  return c;
}

export function characterById(id: string): CharacterDefinition | undefined {
  return CHARACTERS.find((d) => d.id === id);
}

/** Chair offset by visual seat: the local player (0) sits slightly left for the right-shoulder camera. */
export const VISUAL_SEAT_OFFSET_X: readonly number[] = [-0.08, 0, 0, 0];

/**
 * A character placed at a visual seat (0 = local player). The table is four-fold
 * symmetric, so contact baking only depends on the chair offset, which is per visual seat.
 */
const placed = new WeakMap<CharacterDefinition, Map<Seat, CharacterDefinition>>();

/**
 * The same object is returned for the same (definition, seat): character views key their
 * memoised meshes and baked clips on `def`, so a fresh object on every room update would
 * rebuild the character (and rebake its clips) each time the server sends a snapshot.
 */
export function placeCharacter(def: CharacterDefinition, visualSeat: Seat): CharacterDefinition {
  let bySeat = placed.get(def);
  if (!bySeat) placed.set(def, (bySeat = new Map()));
  let out = bySeat.get(visualSeat);
  if (!out) bySeat.set(visualSeat, (out = { ...def, seat: visualSeat, seatOffsetX: VISUAL_SEAT_OFFSET_X[visualSeat] ?? 0 }));
  return out;
}
