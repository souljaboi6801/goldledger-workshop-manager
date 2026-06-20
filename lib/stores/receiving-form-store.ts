import { create } from "zustand";

/**
 * In-memory snapshot of the in-progress Receiving form so it survives
 * navigating between tabs/pages within the same browser session. It is NOT
 * persisted to localStorage, so a tab close / refresh clears it (session-only).
 *
 * The receiving form is built on react-hook-form; rather than re-implement every
 * field as store state, we mirror the RHF value snapshot here and restore it on
 * mount. This keeps RHF + zod validation intact while giving cross-tab persistence.
 */
export interface ReceivingFormSnapshot {
  /** Latest react-hook-form values (null until the form has been touched). */
  values: Record<string, unknown> | null;
  draftItems: unknown[];
  selectedOrderId: string | null;
  weightManuallyEdited: boolean;
  /** True once a real snapshot has been written (used to skip token auto-reset). */
  hydrated: boolean;
}

interface ReceivingFormStore extends ReceivingFormSnapshot {
  setValues: (values: Record<string, unknown>) => void;
  setDraftItems: (draftItems: unknown[]) => void;
  setSelectedOrderId: (selectedOrderId: string | null) => void;
  setWeightManuallyEdited: (weightManuallyEdited: boolean) => void;
  reset: () => void;
}

const initialState: ReceivingFormSnapshot = {
  values: null,
  draftItems: [],
  selectedOrderId: null,
  weightManuallyEdited: false,
  hydrated: false,
};

export const useReceivingFormStore = create<ReceivingFormStore>((set) => ({
  ...initialState,
  setValues: (values) => set({ values, hydrated: true }),
  setDraftItems: (draftItems) => set({ draftItems }),
  setSelectedOrderId: (selectedOrderId) => set({ selectedOrderId }),
  setWeightManuallyEdited: (weightManuallyEdited) => set({ weightManuallyEdited }),
  reset: () => set(initialState),
}));
