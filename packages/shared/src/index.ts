export * from './rng';

export type Seat = 0 | 1 | 2 | 3;
export const SEATS: readonly Seat[] = [0, 1, 2, 3];
export const nextSeat = (s: Seat): Seat => ((s + 1) % 4) as Seat;
export const seatOffset = (from: Seat, to: Seat): number => (to - from + 4) % 4;
