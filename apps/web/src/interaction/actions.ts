/** Player intents → server commands. Nothing here changes game state locally. */
import type { LegalAction } from '@jade/game-engine';
import { useNetStore } from '../net/netStore';
import { useInteractionStore } from '../stores/interactionStore';

/** Tiles the server says may be discarded right now (empty when it is not our decision). */
export function discardableTiles(legal: readonly LegalAction[] | undefined): readonly number[] {
  const d = legal?.find((l) => l.type === 'DISCARD_TILE');
  return d && d.type === 'DISCARD_TILE' ? d.tiles : [];
}

export function canDiscard(tileId: number | null): boolean {
  if (tileId === null) return false;
  return discardableTiles(useNetStore.getState().update?.view.legal).includes(tileId);
}

/** Sends DISCARD_TILE for the selected tile if the server listed it as legal. */
export function discardSelected(): boolean {
  const tileId = useInteractionStore.getState().selectedTileId;
  if (tileId === null || !canDiscard(tileId)) return false;
  void useNetStore.getState().act('DISCARD_TILE', { tile: tileId });
  return true;
}
