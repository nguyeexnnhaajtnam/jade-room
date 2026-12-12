/** Pattern catalogue (docs/ruleset.md §8). Values are HKOS_V1 rules. */
export type PatternCategory = 'hand' | 'honor' | 'bonus' | 'win' | 'limit';

export interface PatternDef {
  readonly id: string;
  readonly name: string;
  readonly chinese: string;
  readonly faan: number;
  readonly category: PatternCategory;
  readonly description: string;
}

const def = (id: string, name: string, chinese: string, faan: number, category: PatternCategory, description: string): PatternDef => ({
  id,
  name,
  chinese,
  faan,
  category,
  description,
});

export const PATTERNS = {
  'P-COMMON': def('P-COMMON', 'Common Hand', '平糊', 1, 'hand', 'All four sets are chows.'),
  'P-ALL-TRIPLETS': def('P-ALL-TRIPLETS', 'All in Triplets', '對對糊', 3, 'hand', 'All four sets are pongs or kongs.'),
  'P-MIXED-ONE-SUIT': def('P-MIXED-ONE-SUIT', 'Mixed One Suit', '混一色', 3, 'hand', 'One numbered suit plus honors.'),
  'P-ALL-ONE-SUIT': def('P-ALL-ONE-SUIT', 'All One Suit', '清一色', 7, 'hand', 'One numbered suit, no honors.'),
  'P-MIXED-ORPHANS': def('P-MIXED-ORPHANS', 'Mixed Orphans', '花幺九', 1, 'hand', 'Only 1s, 9s and honors (both present).'),
  'P-SMALL-DRAGONS': def('P-SMALL-DRAGONS', 'Small Dragons', '小三元', 5, 'hand', 'Two dragon pongs plus a pair of the third dragon.'),
  'P-GREAT-DRAGONS': def('P-GREAT-DRAGONS', 'Great Dragons', '大三元', 8, 'hand', 'Pongs of all three dragons.'),
  'P-SMALL-WINDS': def('P-SMALL-WINDS', 'Small Winds', '小四喜', 6, 'hand', 'Three wind pongs plus a pair of the fourth wind.'),
  'P-SEVEN-PAIRS': def('P-SEVEN-PAIRS', 'Seven Pairs', '七對子', 4, 'hand', 'Seven different pairs, fully concealed.'),
  'H-DRAGON': def('H-DRAGON', 'Dragon Pong', '三元牌', 1, 'honor', 'Pong or kong of a dragon.'),
  'H-SEAT-WIND': def('H-SEAT-WIND', 'Seat Wind', '門風', 1, 'honor', 'Pong or kong of your seat wind.'),
  'H-PREVAILING-WIND': def('H-PREVAILING-WIND', 'Prevailing Wind', '圈風', 1, 'honor', 'Pong or kong of the prevailing wind.'),
  'B-NO-BONUS': def('B-NO-BONUS', 'No Flowers', '無花', 1, 'bonus', 'No bonus tiles exposed.'),
  'B-OWN-FLOWER': def('B-OWN-FLOWER', 'Own Flower', '正花', 1, 'bonus', 'The flower matching your seat wind.'),
  'B-OWN-SEASON': def('B-OWN-SEASON', 'Own Season', '正季', 1, 'bonus', 'The season matching your seat wind.'),
  'B-ALL-FLOWERS': def('B-ALL-FLOWERS', 'All Four Flowers', '一台花', 2, 'bonus', 'All four flowers.'),
  'B-ALL-SEASONS': def('B-ALL-SEASONS', 'All Four Seasons', '一台季', 2, 'bonus', 'All four seasons.'),
  'W-SELF-DRAW': def('W-SELF-DRAW', 'Self-Drawn', '自摸', 1, 'win', 'Won on a tile you drew.'),
  'W-CONCEALED': def('W-CONCEALED', 'Fully Concealed', '門前清', 1, 'win', 'No melds claimed from discards.'),
  'W-ROB-KONG': def('W-ROB-KONG', 'Robbing a Kong', '搶槓', 1, 'win', 'Won on a tile added to a kong.'),
  'W-LAST-TILE': def('W-LAST-TILE', 'Last Tile', '海底撈月', 1, 'win', 'Self-drawn on the last tile of the wall.'),
  'W-KONG-REPLACEMENT': def('W-KONG-REPLACEMENT', 'Win on Kong', '槓上開花', 2, 'win', 'Self-drawn on a kong replacement tile.'),
  'W-DOUBLE-KONG': def('W-DOUBLE-KONG', 'Win on Double Kong', '槓上槓', 8, 'win', 'Self-drawn after two kongs in a row.'),
  'L-THIRTEEN-ORPHANS': def('L-THIRTEEN-ORPHANS', 'Thirteen Orphans', '十三么', 13, 'limit', 'One of each terminal and honor plus a pair.'),
  'L-GREAT-WINDS': def('L-GREAT-WINDS', 'Great Winds', '大四喜', 13, 'limit', 'Pongs of all four winds.'),
  'L-ALL-KONGS': def('L-ALL-KONGS', 'All Kongs', '十八羅漢', 13, 'limit', 'Four kongs.'),
  'L-HEAVENLY': def('L-HEAVENLY', 'Heavenly Hand', '天糊', 13, 'limit', 'Dealer wins on the dealt hand.'),
  'L-EARTHLY': def('L-EARTHLY', 'Earthly Hand', '地糊', 13, 'limit', "Win on the dealer's first discard."),
  'L-ALL-HONORS': def('L-ALL-HONORS', 'All Honors', '字一色', 10, 'limit', 'Only honor tiles.'),
  'L-ALL-CONCEALED-TRIPLETS': def('L-ALL-CONCEALED-TRIPLETS', 'All Concealed Triplets', '四暗刻', 10, 'limit', 'Four concealed pongs or kongs.'),
  'L-ALL-TERMINALS': def('L-ALL-TERMINALS', 'All Terminals', '么九', 10, 'limit', 'Only 1s and 9s.'),
  'L-NINE-GATES': def('L-NINE-GATES', 'Nine Gates', '九子連環', 10, 'limit', '1112345678999 in one suit plus any tile of that suit.'),
} as const satisfies Record<string, PatternDef>;

export type PatternId = keyof typeof PATTERNS;
export const PATTERN_IDS = Object.keys(PATTERNS) as PatternId[];
