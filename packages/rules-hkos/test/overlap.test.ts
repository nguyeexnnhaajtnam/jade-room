/** R-WIN, R-FAAN overlap/exclusion rules, R-PTS, R-PAY. */
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { HKOS_V1, basePoints, isWinningStructure, parseKinds, settleWin, type RulesetConfig } from '../src';
import { ids, score } from './helpers';

describe('winning structure (R-WIN)', () => {
  it('accepts standard, seven pairs and thirteen orphans; rejects incomplete hands', () => {
    expect(isWinningStructure(parseKinds('123m 456m 789p 234s 55s'), [])).toBe(true);
    expect(isWinningStructure(parseKinds('11m 33m 55p 77p 99s 22s EE'), [])).toBe(true);
    expect(isWinningStructure(parseKinds('19m 19p 19s ESWN RdGdWd E'), [])).toBe(true);
    expect(isWinningStructure(parseKinds('123m 456m 789p 234s 56s'), [])).toBe(false);
    expect(isWinningStructure(parseKinds('123m 456m 789p 234s 5s'), [])).toBe(false);
  });
  it('R-WIN-2: seven pairs need seven different pairs', () => {
    expect(isWinningStructure(parseKinds('11m 11m 55p 77p 99s 22s EE'), [])).toBe(false);
  });
  it('accounts for declared kongs (14 + k tiles)', () => {
    expect(score({ concealed: '456p 789s 234s 55m', melds: ['kong 1m'], win: '5m' })).not.toBeNull();
  });
  it('R-WIN-5: picks the decomposition with the most faan', () => {
    // 111 222 333m can be three pongs or three chows; four chows earn the Common Hand.
    expect(ids({ concealed: '111m 222m 333m 789p 55s', win: '5s', method: 'selfDraw' })).toContain('P-COMMON');
  });
  it('R-WIN-4: structurally complete but below minimum is not a legal win', () => {
    const r = score({ concealed: '456p 789s 234s 55m', melds: ['chow 123m'], win: '5m' })!;
    expect(r.qualifies).toBe(false);
  });
  it('R-WIN-4: bonus-tile faan does not count toward the minimum by default', () => {
    const r = score({ concealed: '456p 789s 234s 55m', melds: ['chow 123m'], win: '5m', bonus: 'F1F2F3F4', seat: 0 })!;
    expect(r.rawFaan).toBe(3);
    expect(r.qualifies).toBe(false);
    const lenient: RulesetConfig = { ...HKOS_V1, bonusCountsTowardMinimum: true };
    expect(score({ concealed: '456p 789s 234s 55m', melds: ['chow 123m'], win: '5m', bonus: 'F1F2F3F4', seat: 0 }, lenient)!.qualifies).toBe(true);
  });
});

describe('overlap and exclusions (§8)', () => {
  it('all one suit never also scores mixed one suit', () => {
    expect(ids({ concealed: '111p 234p 567p 888p 99p', win: '9p' })).not.toContain('P-MIXED-ONE-SUIT');
  });
  it('great dragons includes the dragon pongs', () => {
    const r = score({ concealed: 'RdRdRd GdGdGd 234s 55s', melds: ['pong Wd'], win: '5s' })!;
    expect(r.patterns.map((p) => p.id)).not.toContain('H-DRAGON');
    expect(r.exclusions.some((e) => e.id === 'H-DRAGON' && e.by === 'P-GREAT-DRAGONS')).toBe(true);
  });
  it('small dragons includes its two dragon pongs', () => {
    expect(ids({ concealed: 'RdRdRd GdGdGd WdWd 234s 567s', win: '7s' })).not.toContain('H-DRAGON');
  });
  it('small winds includes mixed one suit but keeps seat/prevailing wind faan', () => {
    const p = ids({ concealed: 'SSS WWW NN 234m', melds: ['pong E'], win: 'N', seat: 1, prevailing: 0 })!;
    expect(p).not.toContain('P-MIXED-ONE-SUIT');
    expect(p).toEqual(expect.arrayContaining(['P-SMALL-WINDS', 'H-SEAT-WIND', 'H-PREVAILING-WIND']));
  });
  it('seat and prevailing wind stack when they are the same wind', () => {
    const p = ids({ concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', seat: 0, prevailing: 0 })!;
    expect(p).toEqual(expect.arrayContaining(['H-SEAT-WIND', 'H-PREVAILING-WIND']));
  });
  it('all four flowers replaces own flower', () => {
    const p = ids({ concealed: '123m 456p 789s 11m', melds: ['pong E'], win: '1m', seat: 1, bonus: 'F1F2F3F4' })!;
    expect(p).toContain('B-ALL-FLOWERS');
    expect(p).not.toContain('B-OWN-FLOWER');
  });
  it('mixed orphans stacks with all in triplets', () => {
    expect(ids({ concealed: '111m 999p EEE NN', melds: ['pong 9s'], win: 'N' })).toEqual(expect.arrayContaining(['P-MIXED-ORPHANS', 'P-ALL-TRIPLETS']));
  });
  it('seven pairs never earns W-CONCEALED', () => {
    expect(ids({ concealed: '11m 33m 55p 77p 99s 22s EE', win: 'E' })).not.toContain('W-CONCEALED');
  });
  it('win on kong includes self-draw; double kong includes both', () => {
    const k1 = ids({ concealed: '123m 456p 789s 11m', melds: ['kong E'], win: '1m', method: 'selfDraw', kongChain: 1 })!;
    expect(k1).not.toContain('W-SELF-DRAW');
    const k2 = ids({ concealed: '123m 789s 11m', melds: ['kong E', 'ckong 5p'], win: '1m', method: 'selfDraw', kongChain: 2 })!;
    expect(k2).not.toContain('W-KONG-REPLACEMENT');
    expect(k2).not.toContain('W-SELF-DRAW');
  });
  it('limit hands drop honor and bonus faan but keep winning conditions', () => {
    const r = score({ concealed: 'WWW NNN 55m', melds: ['pong E', 'pong S'], win: '5m', bonus: 'F2', seat: 1 })!;
    expect(r.limit).toBe(true);
    expect(r.patterns.map((p) => p.id)).toEqual(['L-GREAT-WINDS']);
    expect(r.exclusions.some((e) => e.id === 'B-OWN-FLOWER')).toBe(true);
    expect(r.totalFaan).toBe(10);
  });
  it('only the highest limit counts', () => {
    const g = score({ concealed: 'WWW NNN RdRd', melds: ['pong E', 'pong S'], win: 'Rd' })!;
    expect(g.patterns[0]!.id).toBe('L-GREAT-WINDS');
    expect(g.exclusions.some((e) => e.id === 'L-ALL-HONORS' && e.by === 'L-GREAT-WINDS')).toBe(true);
  });
  it('all concealed triplets needs a self-draw or a discard completing the pair', () => {
    expect(ids({ concealed: '111m 333p 555s 777s 99m', win: '9m' })).toContain('L-ALL-CONCEALED-TRIPLETS');
    const p = ids({ concealed: '111m 333p 555s 777s 99m', win: '7s' })!;
    expect(p).not.toContain('L-ALL-CONCEALED-TRIPLETS');
    expect(p).toContain('P-ALL-TRIPLETS');
  });
  it('nine gates is a limit hand', () => {
    expect(score({ concealed: '1112345678999m 9m', win: '9m', method: 'selfDraw' })!.limit).toBe(true);
  });
  it('maxFaan is configurable (13 keeps the full limit value)', () => {
    const r = score({ concealed: '19m 19p 19s ESWN RdGdWd Wd', win: 'Wd' }, { ...HKOS_V1, maxFaan: 13 })!;
    expect(r.totalFaan).toBe(13);
  });
});

describe('points and payments (R-PTS, R-PAY)', () => {
  it('half-spicy and full schedules', () => {
    expect([3, 4, 5, 6, 7, 8, 9, 10].map((f) => basePoints(f, HKOS_V1))).toEqual([8, 16, 24, 32, 48, 64, 96, 128]);
    const full: RulesetConfig = { ...HKOS_V1, pointSchedule: 'full', maxFaan: 13 };
    expect(basePoints(13, full)).toBe(8192);
    expect(basePoints(12, HKOS_V1)).toBe(128); // capped at maxFaan 10
  });
  it('payments are zero-sum and paid by the right players', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 3 }), fc.option(fc.integer({ min: 0, max: 3 })), fc.integer({ min: 3, max: 13 }), (winner, payer, faan) => {
        if (payer === winner) return;
        const s = settleWin(winner, payer, faan, HKOS_V1);
        expect(s.deltas.reduce((a, b) => a + b, 0)).toBe(0);
        expect(s.deltas[winner]).toBeGreaterThan(0);
        if (payer === null) expect(s.deltas[winner]).toBe(1.5 * s.base);
        else expect(s.deltas[payer]).toBe(-s.base);
      }),
    );
  });
});
