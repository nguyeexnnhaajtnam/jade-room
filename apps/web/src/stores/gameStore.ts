/**
 * What the 3D table renders: the latest authoritative view from the server, mapped to
 * visual seats. Written only by the network layer (net/netStore.ts); never mutated
 * optimistically, so the scene can never disagree with the server for long.
 */
import { create } from 'zustand';
import { EMPTY_TABLE, type TableModel } from '../net/tableModel';

export interface GameStore {
  table: TableModel;
  setTable(table: TableModel): void;
}

export const useGameStore = create<GameStore>((set) => ({
  table: EMPTY_TABLE,
  setTable(table) {
    set({ table });
  },
}));
