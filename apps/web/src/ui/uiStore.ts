/** Purely presentational UI toggles. */
import { create } from 'zustand';

export const useUiStore = create<{
  rulesOpen: boolean;
  setRulesOpen(v: boolean): void;
  creditsOpen: boolean;
  setCreditsOpen(v: boolean): void;
}>((set) => ({
  rulesOpen: false,
  setRulesOpen: (rulesOpen) => set({ rulesOpen }),
  creditsOpen: false,
  setCreditsOpen: (creditsOpen) => set({ creditsOpen }),
}));
