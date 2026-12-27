/**
 * URL switches for asset review captures (approval screenshots are taken in the running game,
 * not in Blender). None of them touch gameplay state.
 *
 *   ?inspect=standing&who=youngster&shot=front   character standing in the room, bind pose,
 *                                                 fixed camera (front|threequarter|side|rear|face)
 *   ?inspect=standing&who=all                     the whole cast standing side by side
 *   ?view=1                                       main-menu backdrop only: rotate the default cast so
 *                                                 seat 1's character sits in the player's chair
 *   ?pose=discard&at=0.45                         hold every character in one clip at a fraction
 *                                                 of its duration (tile-interaction stills)
 *   ?asset=placeholder                            show placeholder bodies even where a GLB exists
 *   ?glb=youngster,uncle                          only these characters use their GLB (benchmarks
 *                                                 against earlier milestones)
 *   ?quaternius=0 | ?quaternius                   localhost only: previous characters | the Quaternius cast (default)
 *                                                 characters (characters/quaterniusCast.ts)
 *   ?clean                                        hide the HUD
 *   ?cam=yaw,pitch,dist[,tx,ty,tz,fov]            gameplay camera override (camera/CameraRig.tsx)
 *   ?studio                                       neutral review lighting (environment/StudioLighting):
 *                                                 grey backdrop, camera-relative key/fill/rim, Neutral
 *                                                 tone mapping at exposure 1; parlour walls and props
 *                                                 hidden (table and chairs stay). Review only.
 *   ?solo                                         seated review: draw only the character in the
 *                                                 player's chair (no other seated body in frame)
 *   ?inspect=standing&shot=hand&side=R&hand=pinch hand close-up with a named hand pose applied to
 *                                                 the standing character (animation/handPoses.ts)
 */
import { ANIMATION_NAMES, type AnimationName } from '../animation/clipNames';

export type InspectShot = 'front' | 'threequarter' | 'side' | 'rear' | 'face' | 'portrait' | 'facethreequarter' | 'hand' | 'handpalm';

export interface InspectParams {
  readonly standing: boolean;
  readonly who: string;
  readonly shot: InspectShot;
  readonly forcePlaceholder: boolean;
  /** When set, only these character ids may load their production GLB. */
  readonly glbOnly: readonly string[] | null;
  readonly clean: boolean;
  /** Main-menu cast rotation (0-3): seat `view`'s character takes the player's chair. */
  readonly view: number;
  readonly pose: AnimationName | null;
  readonly poseAt: number;
  /** Neutral review lighting and backdrop. */
  readonly studio: boolean;
  /** Hand pose name for the hand close-up shots. */
  readonly hand: string | null;
  /** Seated review: only the character in visual seat 0 is drawn. */
  readonly solo: boolean;
}

const SHOTS: readonly InspectShot[] = ['front', 'threequarter', 'side', 'rear', 'face', 'portrait', 'facethreequarter', 'hand', 'handpalm'];

function read(): InspectParams {
  const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const shot = q.get('shot') as InspectShot | null;
  return {
    standing: q.get('inspect') === 'standing',
    who: q.get('who') ?? 'youngster',
    shot: shot && SHOTS.includes(shot) ? shot : 'front',
    forcePlaceholder: q.get('asset') === 'placeholder',
    glbOnly: q.has('glb') ? (q.get('glb') ?? '').split(',').filter(Boolean) : null,
    clean: q.has('clean'),
    view: ((Number(q.get('view')) || 0) % 4 + 4) % 4,
    pose: (ANIMATION_NAMES as readonly string[]).includes(q.get('pose') ?? '') ? (q.get('pose') as AnimationName) : null,
    poseAt: Math.min(1, Math.max(0, Number(q.get('at') ?? 0.5))),
    studio: q.has('studio'),
    hand: q.get('hand'),
    solo: q.has('solo'),
  };
}

export const INSPECT: InspectParams = read();

/** Whether a character's production GLB may be shown under the current review switches. */
export function glbAllowed(id: string): boolean {
  return !INSPECT.forcePlaceholder && (INSPECT.glbOnly === null || INSPECT.glbOnly.includes(id));
}
