import { create } from "zustand";

/** Session-only snapshot of the in-progress Completed-tab form (RHF values). */
interface CompletedFormStore {
  values: Record<string, unknown> | null;
  setValues: (values: Record<string, unknown>) => void;
  reset: () => void;
}

export const useCompletedFormStore = create<CompletedFormStore>((set) => ({
  values: null,
  setValues: (values) => set({ values }),
  reset: () => set({ values: null }),
}));
