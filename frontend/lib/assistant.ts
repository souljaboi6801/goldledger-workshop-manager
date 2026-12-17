import { apiFetch, readError } from "@/lib/api";
import { useReceivingFormStore } from "@/lib/stores/receiving-form-store";

/* The Shop Assistant: same shapes as backend/app/ai/agent.py and draft.py. */

export type Role = "user" | "assistant";
export interface Turn { role: Role; text: string }

export interface Due { grams: string; who_owes: string }
export interface DraftCustomer { customer_id: string; customer_code: string | null; name: string; city: string | null; total_due: Due }
export interface DraftItem {
  model_id: string | null; model_name: string | null; length: string; length_unit: string | null;
  clip: string; seal: string; final_weight: number; remarks: string;
}
export interface OrderDraft {
  customer: DraftCustomer | null; new_customer: string | null; phone_order: boolean; weight: number; weight_grams: string;
  fineness: number; touch_value: number; touch_type: "half" | "full" | "purity" | null;
  custom_purity: number; expected_delivery: string | null; weight_remarks: string;
  items: DraftItem[]; missing: string[]; problems: string[]; not_said: string[];
}
export interface Source { tool: string; input: Record<string, unknown>; output: unknown }
export interface Reply { text: string; draft: OrderDraft | null; sources: Source[] }

/** Ask the assistant. The whole chat goes along: the server keeps nothing. */
export async function askAssistant(turns: Turn[]): Promise<Reply> {
  const res = await apiFetch("/assistant/chat", {
    method: "POST",
    body: JSON.stringify({ messages: turns.slice(-20) }),
  });
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as Reply;
}

/** A voice note to text. The owner edits it in the chat box before sending. */
export async function transcribe(audio: Blob): Promise<string> {
  const form = new FormData();
  const ext = (audio.type.split("/")[1] ?? "webm").split(";")[0];
  form.append("audio", audio, `voice.${ext}`);
  const res = await apiFetch("/assistant/transcribe", { method: "POST", body: form });
  if (!res.ok) throw new Error(await readError(res));
  return ((await res.json()) as { text: string }).text;
}

/** A draft goes into the form only when nothing is missing: the form never guesses either. */
export function isReady(draft: OrderDraft): boolean {
  return draft.missing.length === 0 && draft.problems.length === 0 &&
    (draft.customer !== null || draft.new_customer !== null);
}

/**
 * Put the draft into the Receiving form, as if the owner had typed it. One item fills the
 * fields; with several, all but the last are queued under the same bill, as "Add item" does.
 * The owner still enters the bill number and clicks Submit.
 */
export async function fillOrderForm(draft: OrderDraft): Promise<void> {
  if (!isReady(draft)) throw new Error("The draft is not complete yet");
  const known = draft.customer;
  const [token, customer] = await Promise.all([
    apiFetch("/orders/next-token").then((r) => (r.ok ? r.json() : null)),
    known
      ? apiFetch(`/customers/${known.customer_id}`).then((r) => (r.ok ? r.json() : null))
      : null,
  ]);
  const gold = {
    weight: draft.weight,
    fineness: draft.fineness,
    touchValue: draft.touch_value,
    // Only reached when the touch type was said, or there is no touch at all.
    touchType: draft.touch_type ?? "half",
    customPurity: draft.custom_purity,
    phoneOrder: draft.phone_order,
  };
  const item = (it: DraftItem) => ({
    modelId: it.model_id ?? "",
    length: it.length,
    lengthUnit: it.length_unit ?? "INCH",
    clip: it.clip,
    seal: it.seal,
    finalWeight: it.final_weight,
    remarks: it.remarks,
    expectedDelivery: draft.expected_delivery ?? "",
  });
  const queued = draft.items.slice(0, -1).map((it) => ({
    id: crypto.randomUUID(),
    modelName: it.model_name ?? "—",
    ...gold,
    ...item(it),
    wastage: 0,
    makingCharges: 0,
  }));
  const last = draft.items[draft.items.length - 1];
  useReceivingFormStore.getState().fill({
    values: {
      tokenNo: token?.nextToken ?? 1,
      billNo: "",
      contactNo: customer?.data?.phone ?? "",
      // A new customer is added by the owner in the form's own box, which then selects them.
      customerId: known?.customer_id ?? "",
      ...gold,
      ...item(last),
      balance: 0,
      wastage: 0,
      makingCharges: 0,
      weightRemarks: draft.weight_remarks,
    },
    draftItems: queued,
    // A weight that was said, without touch, must not be worked out again by the form.
    weightManuallyEdited: !draft.phone_order && draft.touch_value === 0 && draft.weight > 0,
    newCustomerName: known ? null : draft.new_customer,
  });
}
