import twilio from "twilio";
import { prisma } from "@/lib/prisma";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME || "பெருமாள் நகைக்கடை";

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

/** Normalize a stored phone (e.g. "9442880235") into "whatsapp:+91XXXXXXXXXX". */
function toWhatsApp(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  const withCc = digits.startsWith("91") ? digits : `91${digits}`;
  return `whatsapp:+${withCc}`;
}

export interface OrderBreakdownItem {
  tokenNo: number;
  billNo: string;
  date: string;
  modelName: string;
  balance: number;
}

/**
 * Fetch a customer's recent orders that still carry a non-zero balance,
 * formatted for the due-alert message. Shared by the WhatsApp API routes
 * (send + preview) so the previewed text matches exactly what is sent.
 */
export async function fetchDueBreakdown(customerId: string): Promise<OrderBreakdownItem[]> {
  const orders = await prisma.order.findMany({
    where: {
      customerId,
      status: { in: ["completed", "delivered"] },
    },
    include: { model: { select: { name: true } }, duePayments: { select: { amountPaid: true } } },
    orderBy: { createdAt: "desc" },
    take: 20,
  });

  // Live per-order due = frozen completion balance − linked payments (gold returned → 0).
  // Reading the stored orderBalance alone was the bug: Due-tab payments only adjust
  // Customer.totalDue, so the raw field is stale.
  return orders
    .map((o) => {
      const anchor = o.originalBalance ?? o.orderBalance ?? 0;
      const paid = o.duePayments.reduce((s, p) => s + p.amountPaid, 0);
      const live = o.goldReturnedImmediately ? 0 : anchor - (anchor > 0 ? paid : -paid);
      return { o, live };
    })
    .filter(({ live }) => Math.abs(live) > 0.0005)
    .slice(0, 10)
    .map(({ o, live }) => ({
      tokenNo: o.tokenNo,
      billNo: o.billNo,
      date: new Date(o.createdAt).toLocaleDateString("en-IN", {
        day: "2-digit", month: "short", year: "numeric",
      }),
      modelName: o.model?.name || "Unknown",
      balance: live,
    }));
}

/** Build the Tamil due-reminder message (pure — no network). */
export function buildDueAlertMessage(
  customerName: string,
  totalDue: number,
  orderBreakdown: OrderBreakdownItem[],
): string {
  let orderLines = "";
  orderBreakdown.forEach((order, index) => {
    const dueText = order.balance > 0
      ? `${order.balance.toFixed(3)} கிராம் (நீங்கள் கடன்)`
      : `${Math.abs(order.balance).toFixed(3)} கிராம் (கடை திருப்பி தர வேண்டும்)`;

    orderLines += `\n${index + 1}. டோக்கன் #${order.tokenNo} (பில் ${order.billNo})\n   தேதி: ${order.date}\n   மாடல்: ${order.modelName}\n   நிலுவை: ${dueText}\n`;
  });

  const totalDueText = totalDue > 0
    ? `மொத்தம் நீங்கள் கடையில் செலுத்த வேண்டிய தங்கம்: *${totalDue.toFixed(3)} கிராம்*`
    : `மொத்தம் கடை உங்களுக்கு திருப்பி தர வேண்டிய தங்கம்: *${Math.abs(totalDue).toFixed(3)} கிராம்*`;

  return `வணக்கம் ${customerName} அவர்களே,

${SHOP_NAME} இலிருந்து உங்கள் நிலுவைத் தொகை குறித்த நினைவூட்டல்:

*உங்கள் ஆர்டர் விவரங்கள்:*${orderLines}
─────────────────────
${totalDueText}

தயவுசெய்து உங்கள் நிலுவையை தீர்க்க கடைக்கு வரவும் அல்லது எங்களை தொடர்பு கொள்ளவும்.

நன்றி!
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
நீங்கள் கொடுத்த தங்கம்: ${d.givenWeight.toFixed(3)} கிராம்
முடிக்கப்பட்ட எடை: ${d.finishedWeight.toFixed(3)} கிராம்
வேஸ்டேஜ்: ${d.wastage.toFixed(3)} கிராம்
மொத்த எடை: ${d.totalWeight.toFixed(3)} கிராம்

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

/* ─── FIX 17: receiving confirmation ────────────────────────────── */
export interface ReceivingItem {
  modelName: string;
  fineness: number;
  touchType: string;
  touchValue: number;
  weight: number;
  length: number;
  lengthUnit: string;
  clip: string;
  seal: string;
  finalWeight: number;
  wastage: number;
  makingCharges: number;
}

export function buildReceivingMessage(
  customerName: string,
  billNo: string,
  tokenNo: number,
  items: ReceivingItem[],
  expectedDelivery: string | null,
): string {
  let itemsText = "";
  items.forEach((item, index) => {
    const touchLabel = item.touchType === "half" ? "அரை தீட்டு"
      : item.touchType === "full" ? "முழு தீட்டு" : "தூய்மை";
    itemsText += `\n*பொருள் ${index + 1}: ${item.modelName}*
நுணுக்கம்: ${item.fineness}
${touchLabel}: ${item.touchValue}
எடை: ${item.weight.toFixed(3)} கிராம்
நீளம்: ${item.length} ${item.lengthUnit}
கிளிப்: ${item.clip || "-"}
சீல்: ${item.seal || "-"}
இறுதி எடை: ${item.finalWeight.toFixed(3)} கிராம்
வேஸ்டேஜ்: ${item.wastage.toFixed(3)} கிராம்
வேலைக்கூலி: ₹${item.makingCharges}
`;
  });

  const deliveryText = expectedDelivery
    ? `எதிர்பார்க்கப்படும் டெலிவரி தேதி: ${new Date(expectedDelivery).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`
    : "";

  return `வணக்கம் ${customerName} அவர்களே,

${SHOP_NAME} உங்கள் ஆர்டர் பெறப்பட்டது!

*வாடிக்கையாளர் விவரங்கள்*
பெயர்: ${customerName}
பில் எண்: ${billNo}
டோக்கன்: ${tokenNo}

*பொருள் விவரங்கள்*${itemsText}
─────────────────────
${deliveryText}

உங்கள் ஆர்டரை பெற்றதற்கு நன்றி! உங்கள் பொருள் தயாரிக்கப்பட்டவுடன் உங்களுக்கு தெரிவிக்கப்படும்.

${SHOP_NAME}`;
}

export async function sendReceivingConfirmation(
  phone: string,
  customerName: string,
  billNo: string,
  tokenNo: number,
  items: ReceivingItem[],
  expectedDelivery: string | null,
): Promise<{ success: boolean; sid?: string; error?: string }> {
  return sendWhatsAppMessage(phone, buildReceivingMessage(customerName, billNo, tokenNo, items, expectedDelivery));
}
