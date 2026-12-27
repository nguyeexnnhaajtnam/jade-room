/**
 * Display names and glyphs for tile kinds in the rules-hkos encoding:
 * 0–8 characters (萬) · 9–17 dots (筒) · 18–26 bamboo (索) · 27–30 winds · 31–33 dragons ·
 * 34–37 flowers · 38–41 seasons.
 */
import { bonusNumber, isFlower, isSeason, rankOf, type Kind } from '@jade/rules-hkos';

export type FaceSuit = 'characters' | 'dots' | 'bamboo' | 'winds' | 'dragons' | 'flowers' | 'seasons';

const NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'] as const;
const WINDS = ['東', '南', '西', '北'] as const;
export const WIND_NAMES = ['Đông', 'Nam', 'Tây', 'Bắc'] as const;
const DRAGONS = ['中', '發', '白'] as const;
const DRAGON_NAMES = ['Trung', 'Phát', 'Bạch'] as const;
const FLOWERS = ['梅', '蘭', '菊', '竹'] as const;
const FLOWER_NAMES = ['Mai', 'Lan', 'Cúc', 'Trúc'] as const;
const SEASONS = ['春', '夏', '秋', '冬'] as const;
const SEASON_NAMES = ['Xuân', 'Hạ', 'Thu', 'Đông'] as const;

export interface FaceInfo {
  readonly kind: Kind;
  readonly suit: FaceSuit;
  /** 1–9 suited, 1–4 winds/flowers/seasons, 1–3 dragons. */
  readonly rank: number;
  readonly name: string;
  readonly chinese: string;
  /** Main glyph for honors and bonus tiles. */
  readonly glyph: string;
}

export const numeralGlyph = (rank: number) => NUMERALS[rank - 1] ?? '';

export function faceInfo(kind: Kind): FaceInfo {
  if (!Number.isInteger(kind) || kind < 0 || kind > 41) throw new RangeError(`Invalid tile kind: ${kind}`);
  if (kind < 27) {
    const rank = rankOf(kind);
    const suit: FaceSuit = kind < 9 ? 'characters' : kind < 18 ? 'dots' : 'bamboo';
    const zh = { characters: '萬', dots: '筒', bamboo: '索' }[suit as 'characters'];
    const vi = { characters: 'Vạn', dots: 'Đồng', bamboo: 'Sách' }[suit as 'characters'];
    return { kind, suit, rank, name: `${rank} ${vi}`, chinese: `${NUMERALS[rank - 1]}${zh}`, glyph: NUMERALS[rank - 1]! };
  }
  if (kind < 31) {
    const r = kind - 27;
    return { kind, suit: 'winds', rank: r + 1, name: `Gió ${WIND_NAMES[r]}`, chinese: `${WINDS[r]}風`, glyph: WINDS[r]! };
  }
  if (kind < 34) {
    const r = kind - 31;
    return { kind, suit: 'dragons', rank: r + 1, name: DRAGON_NAMES[r]!, chinese: DRAGONS[r]!, glyph: DRAGONS[r]! };
  }
  const n = bonusNumber(kind);
  if (isFlower(kind)) return { kind, suit: 'flowers', rank: n, name: `Hoa ${n} · ${FLOWER_NAMES[n - 1]}`, chinese: FLOWERS[n - 1]!, glyph: FLOWERS[n - 1]! };
  if (isSeason(kind)) return { kind, suit: 'seasons', rank: n, name: `Mùa ${n} · ${SEASON_NAMES[n - 1]}`, chinese: SEASONS[n - 1]!, glyph: SEASONS[n - 1]! };
  throw new RangeError(`Invalid tile kind: ${kind}`);
}

export const WIND_LABELS = ['東 Đông', '南 Nam', '西 Tây', '北 Bắc'] as const;
export const WIND_GLYPHS = WINDS;
