import { create } from "zustand";

/** Session-only snapshot of the in-progress Due-tab payment form (RHF values). */
interface DueFormStore {
  values: Record<string, unknown> | null;
  setValues: (values: Record<string, unknown>) => void;
  reset: () => void;
}

export const useDueFormStore = create<DueFormStore>((set) => ({
  values: null,
  setValues: (values) => set({ values }),
  reset: () => set({ values: null }),
}));
