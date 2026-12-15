import twilio from "twilio";
import { prisma } from "@/lib/prisma";
import { formatWeight } from "@/lib/utils";
import { formatMeasuredWeight } from "@/lib/weightCalc";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

// Lazily create the client so a missing-credential setup doesn't crash at import time.
let _client: ReturnType<typeof twilio> | null = null;
function getClient() {
  if (!_client) {
    const sid = process.env.TWILIO_ACCOUNT_SID;
    const token = process.env.TWILIO_AUTH_TOKEN;
    if (!sid || !token) throw new Error("Twilio credentials are not configured");
    _client = twilio(sid, token);
  }
  return _client;
}

/** Normalize a stored phone (e.g. "9000000001") into "whatsapp:+91XXXXXXXXXX". */
function toWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const withCc = digits.startsWith("91") ? digits : `91${digits}`;
  return `whatsapp:+${withCc}`;
}

export interface OrderBreakdownItem {
  tokenNo: number;
  billNo: string;
  date: string;
  models: string[];   // every model in the bill — listed simply, no measurements
  balance: number;    // bill-level live due
}

/**
 * Fetch a customer's outstanding due, grouped BY BILL (billNo + tokenNo). Each entry
 * carries the bill's live due and the simple list of every model in that bill (no
 * measurements). Shared by the WhatsApp API routes (send + preview) so the previewed
 * text matches exactly what is sent.
 */
export async function fetchDueBreakdown(customerId: string): Promise<OrderBreakdownItem[]> {
  const orders = await prisma.order.findMany({
    where: {
      customerId,
      status: { in: ["completed", "delivered"] },
    },
    include: { model: { select: { name: true } }, duePayments: { select: { amountPaid: true } } },
    orderBy: { createdAt: "desc" },
    take: 40,
  });

  // Group by bill. Live per-order due = frozen completion balance − linked payments
  // (gold returned → 0); the bill-level balance lives on the primary row and siblings
  // store 0, so summing live per-order dues across the bill yields the bill due.
  const billMap = new Map<string, { tokenNo: number; billNo: string; createdAt: Date; models: string[]; due: number }>();
  for (const o of orders) {
    const anchor = o.originalBalance ?? o.orderBalance ?? 0;
    const paid = o.duePayments.reduce((s, p) => s + p.amountPaid, 0);
    const live = o.goldReturnedImmediately ? 0 : anchor - (anchor > 0 ? paid : -paid);
    const key = `${o.billNo}|${o.tokenNo}`;
    const created = new Date(o.createdAt);
    const entry = billMap.get(key) ?? { tokenNo: o.tokenNo, billNo: o.billNo, createdAt: created, models: [], due: 0 };
    if (o.model?.name) entry.models.push(o.model.name);
    entry.due += live;
    if (created > entry.createdAt) entry.createdAt = created;
    billMap.set(key, entry);
  }

  return [...billMap.values()]
    .filter((b) => Math.abs(b.due) > 0.0005)
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 10)
    .map((b) => ({
      tokenNo: b.tokenNo,
      billNo: b.billNo,
      date: b.createdAt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }),
      models: b.models.length ? b.models : ["—"],
      balance: b.due,
    }));
}

/** Build the Tamil due-reminder message (pure — no network). Lists each bill's models
    as a simple comma-separated list with the bill's due; no measurement details. */
export function buildDueAlertMessage(
  customerName: string,
  totalDue: number,
  orderBreakdown: OrderBreakdownItem[],
): string {
  const orderLines = orderBreakdown.map((order) => {
    const dueText = order.balance > 0
      ? `${order.balance.toFixed(3)}g`
      : `${Math.abs(order.balance).toFixed(3)}g (கடை கடன்)`;
    return `Bill ${order.billNo} (Token #${order.tokenNo}): ${order.models.join(", ")} → Due: ${dueText}`;
  }).join("\n");

  const totalDueText = totalDue > 0
    ? `Total Due: *${totalDue.toFixed(3)}g*`
    : `Total Due: *${Math.abs(totalDue).toFixed(3)}g* (கடை கடன்)`;

  return `வணக்கம் ${customerName} அவர்களே,

${SHOP_NAME} இலிருந்து உங்கள் நிலுவை நினைவூட்டல்:

*உங்கள் Due விவரங்கள்:*
${orderLines}
─────────────────────
${totalDueText}

தயவுசெய்து கடைக்கு வந்து உங்கள் Due-ஐ தீர்க்கவும். நன்றி!
${SHOP_NAME}`;
}

/** Send a pre-built message body to a phone over WhatsApp. */
export async function sendWhatsAppMessage(
  phone: string,
  body: string,
): Promise<{ success: boolean; sid?: string; error?: string }> {
  try {
    const message = await getClient().messages.create({
      from: process.env.TWILIO_WHATSAPP_FROM,
      to: toWhatsApp(phone),
      body,
    });
    return { success: true, sid: message.sid };
  } catch (error) {
    console.error("WhatsApp error:", error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export async function sendWhatsAppDueAlert(
  phone: string,
  customerName: string,
  totalDue: number,
  orderBreakdown: OrderBreakdownItem[] = [],
): Promise<{ success: boolean; sid?: string; error?: string }> {
  return sendWhatsAppMessage(phone, buildDueAlertMessage(customerName, totalDue, orderBreakdown));
}

/* ─── FIX 16: delivery notification ─────────────────────────────── */
export interface DeliveryDetails {
  tokenNo: number;
  billNo: string;
  modelName: string;
  givenWeight: number;
  finishedWeight: number;
  wastage: number;
  totalWeight: number;
  balance: number;
}

export function buildDeliveryMessage(customerName: string, d: DeliveryDetails): string {
  const balanceText = d.balance > 0
    ? `நீங்கள் கடைக்கு செலுத்த வேண்டிய தங்கம்: *${d.balance.toFixed(3)} கிராம்*`
    : d.balance < 0
      ? `கடை உங்களுக்கு திருப்பி தர வேண்டிய தங்கம்: *${Math.abs(d.balance).toFixed(3)} கிராம்*`
      : `நிலுவை இல்லை - முழுமையாக தீர்க்கப்பட்டது ✓`;

  return `வணக்கம் ${customerName} அவர்களே,

${SHOP_NAME} இலிருந்து உங்கள் ஆர்டர் டெலிவரி தகவல்:

*ஆர்டர் விவரங்கள்*
டோக்கன்: ${d.tokenNo}
பில் எண்: ${d.billNo}
மாடல்: ${d.modelName}

*எடை விவரங்கள்*
வரவு எடை: ${formatMeasuredWeight(d.givenWeight)} கிராம்
தீர்மானம் எடை: ${formatWeight(d.finishedWeight)} கிராம்
சேதம்: ${formatWeight(d.wastage)} கிராம்
மொத்த எடை: ${formatWeight(d.totalWeight)} கிராம்

─────────────────────
${balanceText}

உங்கள் நகை இன்று வழங்கப்பட்டது. எங்களுடன் தொடர்பு கொண்டதற்கு நன்றி!

${SHOP_NAME}`;
}

export async function sendDeliveryNotification(
  phone: string,
  customerName: string,
  details: DeliveryDetails,
): Promise<{ success: boolean; sid?: string; error?: string }> {
  return sendWhatsAppMessage(phone, buildDeliveryMessage(customerName, details));
}

/* ─── BATCH 3: consolidated per-batch delivery message ───────────── */
export interface BatchDeliveryItem {
  modelName: string;
  length: string;
  lengthUnit: string;
  clip: string;
  seal: string;
  finalWeight: number; // receiving-time estimate (per item)
}
export interface BatchDeliveryData {
  billNo: string;
  tokenNo: number;
  items: BatchDeliveryItem[];        // items delivered in THIS batch
  combinedFinishedWeight: number;    // this batch's combined finished weight
  combinedWastage: number;           // this batch's combined wastage
  billGivenWeight: number;           // shared given weight for the whole bill
  cumulativeConsumed: number;        // finished+wastage across all finished batches so far
  isFinal: boolean;                  // true when this batch delivers the whole bill
  pending: { modelName: string; expectedDelivery: string | null }[]; // still-to-finish siblings
  finalDue: number;                  // bill due (only meaningful when isFinal)
}

function fmtDeliveryDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? "—" : dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

export function buildBatchDeliveryMessage(customerName: string, d: BatchDeliveryData): string {
  const itemBlocks = d.items.map((it) =>
    `*Item: ${it.modelName}*
Length: ${it.length} ${it.lengthUnit}
கொக்கி: ${it.clip || "-"}
சீல்: ${it.seal || "-"}
Final Weight (estimate): ${formatWeight(it.finalWeight)}g`
  ).join("\n\n");

  if (d.isFinal) {
    const dueLine = d.finalDue > 0.0005
      ? `நீங்கள் கடைக்கு செலுத்த வேண்டிய தங்கம்: ${formatWeight(d.finalDue)}g`
      : d.finalDue < -0.0005
        ? `கடையில் உங்களுக்கு மீதமுள்ளது: ${formatWeight(Math.abs(d.finalDue))}g`
        : "நிலுவை இல்லை - முழுமையாக தீர்க்கப்பட்டது ✓";
    return `வணக்கம் ${customerName} அவர்களே,
${SHOP_NAME} இலிருந்து உங்கள் Order முழுவதும் Delivery ஆனது!

Bill No: ${d.billNo}
Token: #${d.tokenNo}

*Delivered Items:*

${itemBlocks}
─────────────────────
வரவு எடை (மொத்தம்): ${formatMeasuredWeight(d.billGivenWeight)}g
மொத்த தீர்மானம் எடை + சேதம்: ${formatWeight(d.cumulativeConsumed)}g

${dueLine}

உங்கள் அனைத்து நகைகளும் இன்று வழங்கப்பட்டது. நன்றி!
${SHOP_NAME}`;
  }

  const remaining = d.billGivenWeight - d.cumulativeConsumed;
  const pendingBlock = d.pending.length
    ? "\n\n*இன்னும் தயாராக வேண்டிய Items:*\n" +
      d.pending.map((p) => `- ${p.modelName} - Expected: ${fmtDeliveryDate(p.expectedDelivery)}`).join("\n")
    : "";

  return `வணக்கம் ${customerName} அவர்களே,
${SHOP_NAME} இலிருந்து உங்கள் Order Delivery தகவல்:

Bill No: ${d.billNo}
Token: #${d.tokenNo}

*Delivered Items:*

${itemBlocks}
─────────────────────
தீர்மானம் எடை (Combined): ${formatWeight(d.combinedFinishedWeight)}g
சேதம் (Combined): ${formatWeight(d.combinedWastage)}g
மொத்தம்: ${formatWeight(d.combinedFinishedWeight + d.combinedWastage)}g
─────────────────────
வரவு எடை (மொத்தம்): ${formatMeasuredWeight(d.billGivenWeight)}g
இதுவரை பயன்படுத்தியது: ${formatWeight(d.cumulativeConsumed)}g
மீதமுள்ள தங்கம்: ${formatWeight(remaining)}g${pendingBlock}

நன்றி, ${SHOP_NAME}`;
}

/* ─── FIX 17: receiving confirmation ────────────────────────────── */
export interface ReceivingItem {
  modelName: string;
  fineness: number;
  touchType: string;
  touchValue: number;
  customPurity?: number | null;
  weight: number;
  length: string;
  lengthUnit: string;
  clip: string;
  seal: string;
  finalWeight: number;
  wastage: number;
  makingCharges: number;
  expectedDelivery?: string | null;   // per-item expected delivery (for earliest-date note)
}

export function buildReceivingMessage(
  customerName: string,
  billNo: string,
  tokenNo: number,
  items: ReceivingItem[],
  expectedDelivery: string | null,
  corrected = false,
): string {
  // When resent after an edit, prefix a single line so the customer knows the details
  // were corrected (the rest of the message is the normal receiving confirmation).
  const correctionHeader = corrected ? `*(திருத்தப்பட்ட விவரங்கள் — Corrected Order Details)*\n\n` : "";
  // Fineness / Touch / given weight are SHARED across all items (one gold batch) — show
  // them ONCE at the top, not repeated per item (repeating them confuses customers into
  // thinking each item has its own separate given gold).
  const head = items[0];
  const touchTypeLabel = head?.touchType === "purity"
    ? `Purity: ${head?.customPurity ?? 0}%`
    : head?.touchType === "full" ? "Full Touch" : "Half Touch";

  const itemsText = items.map((item, index) =>
    `*${index + 1}. ${item.modelName}*
நீளம்: ${item.length} ${item.lengthUnit}
கொக்கி: ${item.clip || "-"}
சீல்: ${item.seal || "-"}
Final Weight (estimate): ${formatWeight(item.finalWeight)}g
சேதம் (estimate): ${formatWeight(item.wastage)}g
கூலி: ₹${item.makingCharges}`
  ).join("\n\n");

  // Earliest expected-delivery across items (each item may carry its own date).
  const dates = items
    .map((i) => i.expectedDelivery)
    .filter(Boolean)
    .map((d) => new Date(d as string))
    .filter((d) => !isNaN(d.getTime()));
  if (expectedDelivery) {
    const d = new Date(expectedDelivery);
    if (!isNaN(d.getTime())) dates.push(d);
  }
  const earliest = dates.length ? new Date(Math.min(...dates.map((d) => d.getTime()))) : null;
  const distinctDays = new Set(dates.map((d) => d.toDateString())).size;
  const deliveryText = earliest
    ? `Expected Delivery: ${earliest.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}${distinctDays > 1 ? " (earliest item)" : ""}\n`
    : "";

  return `${correctionHeader}வணக்கம் ${customerName} அவர்களே,
${SHOP_NAME} உங்கள் Order பெறப்பட்டது!

Bill No: ${billNo} | Token: #${tokenNo}
பெயர்: ${customerName}

Fineness: ${head?.fineness ?? 0}
Touch: ${head?.touchValue ?? 0} (${touchTypeLabel}) → வரவு எடை: ${formatMeasuredWeight(head?.weight ?? 0)}g

*Items:*

${itemsText}
─────────────────────
${deliveryText}உங்கள் Order தயாரிக்கப்பட்டவுடன் தெரிவிப்போம். நன்றி!
${SHOP_NAME}`;
}

export async function sendReceivingConfirmation(
  phone: string,
  customerName: string,
  billNo: string,
  tokenNo: number,
  items: ReceivingItem[],
  expectedDelivery: string | null,
  corrected = false,
): Promise<{ success: boolean; sid?: string; error?: string }> {
  return sendWhatsAppMessage(phone, buildReceivingMessage(customerName, billNo, tokenNo, items, expectedDelivery, corrected));
}
