/** Who sits where, by visual seat, combining the room (names, characters) and the match view. */
import { useMemo } from 'react';
import type { RoomView } from '@jade/game-protocol';
import type { Seat } from '@jade/shared';
import { CHARACTERS, characterById, placeCharacter, type CharacterDefinition } from '../characters/definitions';
import { useNetStore } from './netStore';
import { INSPECT } from '../inspect/inspectParams';
import { toLogical } from './tableModel';

export interface LineupEntry {
  readonly visual: Seat;
  readonly logical: Seat;
  readonly playerId: string | null;
  readonly name: string | null;
  readonly character: CharacterDefinition | null;
  readonly connected: boolean;
  readonly away: boolean;
  readonly ready: boolean;
  readonly isYou: boolean;
}

/** The local player's logical seat (their visual seat 0). Unseated spectators of the lobby view from seat 0. */
export function viewerSeat(room: RoomView | null, matchViewer: number | null | undefined): Seat {
  return (matchViewer ?? room?.you.seat ?? 0) as Seat;
}

export function buildLineup(room: RoomView | null, viewer: Seat): LineupEntry[] {
  return ([0, 1, 2, 3] as Seat[]).map((visual) => {
    const logical = toLogical(visual, viewer);
    const s = room?.seats[logical];
    const base = s?.character ? characterById(s.character) : undefined;
    // Without a room (main menu) the default cast fills the table as a backdrop.
    // (?view=k rotates that backdrop for review captures: seat k's character in the player's chair.)
    const fallback = room ? undefined : CHARACTERS.find((c) => c.seat === (visual + INSPECT.view) % 4);
    const def = base ?? fallback;
    return {
      visual,
      logical,
      playerId: s?.playerId ?? null,
      name: s?.name ?? (room ? null : (fallback?.displayName ?? null)),
      character: def ? placeCharacter(def, visual) : null,
      connected: s?.connected ?? false,
      away: s?.away ?? false,
      ready: s?.ready ?? false,
      isYou: !!s?.playerId && s.playerId === room?.you.playerId,
    };
  });
}

export function useLineup(): LineupEntry[] {
  const room = useNetStore((s) => s.room);
  const matchViewer = useNetStore((s) => s.update?.view.viewer);
  const viewer = viewerSeat(room, matchViewer);
  return useMemo(() => buildLineup(room, viewer), [room, viewer]);
}
