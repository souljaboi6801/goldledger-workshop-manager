import { apiFetch, readError } from "@/lib/api";

/** What the API did with a WhatsApp message after saving. "none": there was nothing to send. */
export type WhatsAppResult = "sent" | "failed" | "skipped" | "blocked" | "none" | "demo";

const NOT_SENT: Partial<Record<WhatsAppResult, string>> = {
  failed: "WhatsApp message could not be sent",
  skipped: "no WhatsApp sent, customer has no phone number",
  demo: "demo mode, so no WhatsApp is sent",
  blocked: "no WhatsApp sent, this demo only messages the test number",
};

/** "Saved" → "Saved (no WhatsApp sent, …)". `sent` is the full text for a message that went out. */
export function savedText(saved: string, result: WhatsAppResult | undefined, sent: string): string {
  if (result === "sent") return sent;
  const reason = result && NOT_SENT[result];
  return reason ? `${saved} (${reason})` : saved;
}

export interface BulkAlertPreview {
  count: number;
  preview: string;
  skipped: string[];
  blocked: number;
}

/** Due reminders: one customer or bulk, as a preview or for real. */
export async function sendAlert<T>(body: {
  customerId?: string;
  customMessage?: string;
  bulk?: boolean;
  preview?: boolean;
}): Promise<T> {
  const res = await apiFetch("/whatsapp/send-alert", { method: "POST", body: JSON.stringify(body) });
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as T;
}
