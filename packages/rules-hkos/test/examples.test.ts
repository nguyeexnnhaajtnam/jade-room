/** docs/ruleset.md §14 worked examples (R-FAAN, R-PTS, R-PAY). */
import { describe, expect, it } from 'vitest';
import { HKOS_V1, settleWin } from '../src';
import { score } from './helpers';

describe('HKOS_V1 worked examples', () => {
  it('1: mixed one suit + red dragon by discard = 5 faan, discarder pays 24', () => {
    const r = score({ concealed: '123m 456m EE', melds: ['pong 7m', 'pong Rd'], win: 'E', seat: 1 })!;
    expect(r.qualifies).toBe(true);
    expect(r.qualifyingFaan).toBe(4);
    expect(r.totalFaan).toBe(5);
    expect(r.patterns.map((p) => p.id).sort()).toEqual(['B-NO-BONUS', 'H-DRAGON', 'P-MIXED-ONE-SUIT']);
    const s = settleWin(1, 3, r.totalFaan, HKOS_V1);
    expect(s.deltas).toEqual([0, 24, 0, -24]);
  });

  it('2: all one suit, concealed, self-drawn = 9 faan, each pays 48', () => {
    const r = score({ concealed: '111p 234p 567p 888p 99p', win: '9p', method: 'selfDraw', bonus: 'F1', seat: 1 })!;
    expect(r.totalFaan).toBe(9);
    expect(r.patterns.map((p) => p.id).sort()).toEqual(['P-ALL-ONE-SUIT', 'W-CONCEALED', 'W-SELF-DRAW']);
    expect(settleWin(1, null, r.totalFaan, HKOS_V1).deltas).toEqual([-48, 144, -48, -48]);
  });

  it('3: thirteen orphans by discard is capped at 10 faan, 128 points', () => {
    const r = score({ concealed: '19m 19p 19s ESWN RdGdWd Wd', win: 'Wd' })!;
    expect(r.limit).toBe(true);
    expect(r.rawFaan).toBe(13);
    expect(r.totalFaan).toBe(10);
    expect(r.capApplied).toBe(true);
    expect(settleWin(0, 2, r.totalFaan, HKOS_V1).deltas).toEqual([128, 0, -128, 0]);
  });

  it('4: common hand with an exposed chow by discard fails the minimum', () => {
    const r = score({ concealed: '456p 789s 234s 55m', melds: ['chow 123m'], win: '5m' })!;
    expect(r.patterns.map((p) => p.id).sort()).toEqual(['B-NO-BONUS', 'P-COMMON']);
    expect(r.qualifyingFaan).toBe(1);
    expect(r.qualifies).toBe(false);
  });

  it('5: small dragons, self-drawn, concealed: 11 faan capped to 10', () => {
    const r = score({ concealed: 'RdRdRd GdGdGd WdWd 234s 567s', win: '7s', method: 'selfDraw' })!;
    expect(r.rawFaan).toBe(11);
    expect(r.totalFaan).toBe(10);
    expect(settleWin(2, null, r.totalFaan, HKOS_V1).deltas).toEqual([-64, -64, 192, -64]);
  });
});
