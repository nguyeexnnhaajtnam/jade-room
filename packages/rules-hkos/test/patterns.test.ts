/** R-FAAN: every pattern in the HKOS_V1 catalogue has a triggering hand. */
import { describe, expect, it } from 'vitest';
import { PATTERN_IDS, type PatternId } from '../src';
import { ids, type HandSpec } from './helpers';

const CASES: Record<PatternId, HandSpec> = {
  'P-COMMON': { concealed: '123m 456m 789p 234s 55s', win: '5s' },
  'P-ALL-TRIPLETS': { concealed: '999p 555s 777s EE', melds: ['pong 1m'], win: 'E' },
  'P-MIXED-ONE-SUIT': { concealed: '123m 456m 789m WWW NN', win: 'N' },
  'P-ALL-ONE-SUIT': { concealed: '111p 234p 567p 888p 99p', win: '9p' },
  'P-MIXED-ORPHANS': { concealed: '111m 999p EEE NN', melds: ['pong 9s'], win: 'N' },
  'P-SMALL-DRAGONS': { concealed: 'RdRdRd GdGdGd WdWd 234s 567s', win: '7s' },
  'P-GREAT-DRAGONS': { concealed: 'RdRdRd GdGdGd 234s 55s', melds: ['pong Wd'], win: '5s' },
  'P-SMALL-WINDS': { concealed: 'SSS WWW NN 234m', melds: ['pong E'], win: 'N' },
  'P-SEVEN-PAIRS': { concealed: '11m 33m 55p 77p 99s 22s EE', win: 'E', method: 'selfDraw' },
  'H-DRAGON': { concealed: '123m 456m EE', melds: ['pong 7m', 'pong Rd'], win: 'E' },
  'H-SEAT-WIND': { concealed: '123m 456p 789s 11m', melds: ['pong S'], win: '1m', seat: 1 },
  'H-PREVAILING-WIND': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', prevailing: 0 },
  'B-NO-BONUS': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m' },
  'B-OWN-FLOWER': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', seat: 1, bonus: 'F2' },
  'B-OWN-SEASON': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', seat: 1, bonus: 'S2' },
  'B-ALL-FLOWERS': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', bonus: 'F1F2F3F4' },
  'B-ALL-SEASONS': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', bonus: 'S1S2S3S4' },
  'W-SELF-DRAW': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', method: 'selfDraw' },
  'W-CONCEALED': { concealed: '123m 456m 789p 234s 55s', win: '5s' },
  'W-ROB-KONG': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '3m', method: 'robKong' },
  'W-LAST-TILE': { concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', method: 'selfDraw', lastTile: true },
  'W-KONG-REPLACEMENT': { concealed: '123m 456p 789s 11m', melds: ['kong E'], win: '1m', method: 'selfDraw', kongChain: 1 },
  'W-DOUBLE-KONG': { concealed: '123m 789s 11m', melds: ['kong E', 'ckong 5p'], win: '1m', method: 'selfDraw', kongChain: 2 },
  'L-THIRTEEN-ORPHANS': { concealed: '19m 19p 19s ESWN RdGdWd Wd', win: 'Wd' },
  'L-GREAT-WINDS': { concealed: 'WWW NNN 55m', melds: ['pong E', 'pong S'], win: '5m' },
  'L-ALL-KONGS': { concealed: '99s', melds: ['kong 1m', 'kong 2p', 'kong 3s', 'ckong E'], win: '9s', method: 'selfDraw' },
  'L-HEAVENLY': { concealed: '123m 456m 789p 234s 55s', win: '5s', method: 'selfDraw', heavenly: true, seat: 0 },
  'L-EARTHLY': { concealed: '123m 456m 789p 234s 55s', win: '5s', earthly: true },
  'L-ALL-HONORS': { concealed: 'SSS RdRdRd GdGdGd NN', melds: ['pong E'], win: 'N' },
  'L-ALL-CONCEALED-TRIPLETS': { concealed: '111m 333p 555s 777s 99m', win: '9m', method: 'selfDraw' },
  'L-ALL-TERMINALS': { concealed: '999m 111p 999s 11s', melds: ['pong 1m'], win: '1s' },
  'L-NINE-GATES': { concealed: '1112345678999m 5m', win: '5m', method: 'selfDraw' },
};

describe('pattern catalogue coverage', () => {
  it('has a test case for every pattern id', () => {
    expect(Object.keys(CASES).sort()).toEqual([...PATTERN_IDS].sort());
  });
  for (const id of PATTERN_IDS) {
    it(`${id} is awarded`, () => {
      expect(ids(CASES[id])).toContain(id);
    });
  }
});
