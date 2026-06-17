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
      orderBalance: { not: 0 },
    },
    include: { model: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 10, // limit to recent 10 orders to keep the message readable
  });

  return orders.map((o) => ({
    tokenNo: o.tokenNo,
    billNo: o.billNo,
    date: new Date(o.createdAt).toLocaleDateString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
    }),
    modelName: o.model?.name || "Unknown",
    balance: o.orderBalance,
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
