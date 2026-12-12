/** Points and payments (docs/ruleset.md §9–§10). */
import type { RulesetConfig } from './config';

const HALF = [1, 2, 4, 8, 16, 24, 32, 48, 64, 96, 128, 192, 256, 384] as const;

/** R-PTS-1. */
export function basePoints(faan: number, config: RulesetConfig): number {
  const f = Math.max(0, Math.min(config.maxFaan, Math.floor(faan)));
  return config.pointSchedule === 'full' ? 2 ** f : HALF[f]!;
}

export interface PointTransfer {
  readonly from: number;
  readonly to: number;
  readonly amount: number;
}

/**
 * R-PAY-1..4. `payer` is the discarder (or the robbed kong declarer); null means self-draw.
 * Returns per-seat deltas and the individual transfers; deltas always sum to zero.
 */
export function settleWin(winner: number, payer: number | null, faan: number, config: RulesetConfig): { deltas: number[]; transfers: PointTransfer[]; base: number } {
  const base = basePoints(faan, config);
  const deltas = [0, 0, 0, 0];
  const transfers: PointTransfer[] = [];
  if (payer === null) {
    const each = base / 2;
    if (!Number.isInteger(each)) throw new Error(`self-draw payment ${base}/2 is not whole`);
    for (let s = 0; s < 4; s++) {
      if (s === winner) continue;
      deltas[s]! -= each;
      deltas[winner]! += each;
      transfers.push({ from: s, to: winner, amount: each });
    }
  } else {
    if (payer === winner) throw new Error('winner cannot pay themselves');
    deltas[payer]! -= base;
    deltas[winner]! += base;
    transfers.push({ from: payer, to: winner, amount: base });
  }
  return { deltas, transfers, base };
}
