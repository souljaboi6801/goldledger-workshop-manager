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
  /** Goes up each time the Shop Assistant fills the form, so the Receiving tab reloads it. */
  fillCount: number;
  /** A new customer the Shop Assistant's draft names: the form opens its box to add them. */
  newCustomerName: string | null;
}

interface ReceivingFormStore extends ReceivingFormSnapshot {
  setValues: (values: Record<string, unknown>) => void;
  setDraftItems: (draftItems: unknown[]) => void;
  setSelectedOrderId: (selectedOrderId: string | null) => void;
  setWeightManuallyEdited: (weightManuallyEdited: boolean) => void;
  reset: () => void;
  setNewCustomerName: (name: string | null) => void;
  /** Replace the whole form, as the Shop Assistant does with an order draft. Saves nothing. */
  fill: (snapshot: Pick<ReceivingFormSnapshot, "values" | "draftItems" | "weightManuallyEdited" | "newCustomerName">) => void;
}

const initialState: ReceivingFormSnapshot = {
  values: null,
  draftItems: [],
  selectedOrderId: null,
  weightManuallyEdited: false,
  hydrated: false,
  fillCount: 0,
  newCustomerName: null,
};

export const useReceivingFormStore = create<ReceivingFormStore>((set) => ({
  ...initialState,
  setValues: (values) => set({ values, hydrated: true }),
  setDraftItems: (draftItems) => set({ draftItems }),
  setSelectedOrderId: (selectedOrderId) => set({ selectedOrderId }),
  setWeightManuallyEdited: (weightManuallyEdited) => set({ weightManuallyEdited }),
  setNewCustomerName: (newCustomerName) => set({ newCustomerName }),
  reset: () => set((state) => ({ ...initialState, fillCount: state.fillCount })),
  fill: (snapshot) =>
    set((state) => ({
      ...snapshot,
      selectedOrderId: null,
      hydrated: true,
      fillCount: state.fillCount + 1,
    })),
}));
