/** Purely presentational UI toggles. */
import { create } from 'zustand';

export const useUiStore = create<{ rulesOpen: boolean; setRulesOpen(v: boolean): void }>((set) => ({
  rulesOpen: false,
  setRulesOpen: (rulesOpen) => set({ rulesOpen }),
}));
