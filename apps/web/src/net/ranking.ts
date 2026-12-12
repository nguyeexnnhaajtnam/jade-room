/** R-MATCH-4: final ranking by points; ties broken by seat order starting from the initial dealer. */
export function finalRanking(scores: readonly number[], initialDealer: number): number[] {
  const fromDealer = (s: number) => (s - initialDealer + 4) % 4;
  return [0, 1, 2, 3].sort((a, b) => scores[b]! - scores[a]! || fromDealer(a) - fromDealer(b));
}
