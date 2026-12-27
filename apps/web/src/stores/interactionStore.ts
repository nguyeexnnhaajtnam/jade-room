/** Local-player interaction state (hover / selection). Not authoritative game state. */
import { create } from 'zustand';

export interface InteractionState {
  hoveredTileId: number | null;
  selectedTileId: number | null;
}

export interface InteractionStore extends InteractionState {
  chowPreviewIds: readonly number[];
  previewChow(ids: readonly number[]): void;
  hover(tileId: number | null): void;
  /** Click on a tile: selects it, or returns 'discard' if it was already selected. */
  click(tileId: number): 'selected' | 'discard';
  clearSelection(): void;
  /** Drops hover/selection that refer to tiles no longer in hand. */
  syncWithHand(handTileIds: readonly number[]): void;
}

export function applyClick(state: InteractionState, tileId: number): { state: InteractionState; result: 'selected' | 'discard' } {
  if (state.selectedTileId === tileId) return { state, result: 'discard' };
  return { state: { ...state, selectedTileId: tileId }, result: 'selected' };
}

export function applySync(state: InteractionState, ids: readonly number[]): InteractionState {
  const has = (id: number | null) => id !== null && ids.includes(id);
  return {
    hoveredTileId: has(state.hoveredTileId) ? state.hoveredTileId : null,
    selectedTileId: has(state.selectedTileId) ? state.selectedTileId : null,
  };
}

export const useInteractionStore = create<InteractionStore>((set, get) => ({
  hoveredTileId: null,
  selectedTileId: null,
  chowPreviewIds: [],
  previewChow(ids) {
    set({ chowPreviewIds: ids });
  },
  hover(tileId) {
    if (get().hoveredTileId !== tileId) set({ hoveredTileId: tileId });
  },
  click(tileId) {
    const { state, result } = applyClick(get(), tileId);
    set({ selectedTileId: state.selectedTileId });
    return result;
  },
  clearSelection() {
    set({ selectedTileId: null });
  },
  syncWithHand(ids) {
    const s = get();
    const next = applySync(s, ids);
    if (next.hoveredTileId !== s.hoveredTileId || next.selectedTileId !== s.selectedTileId) set(next);
  },
}));
