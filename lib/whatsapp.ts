import twilio from "twilio";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Gold Jewellery Shop";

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

export async function sendWhatsAppDueAlert(
  phone: string,
  customerName: string,
  dueAmount: number
): Promise<{ success: boolean; sid?: string; error?: string }> {
  try {
    const message = await getClient().messages.create({
      from: process.env.TWILIO_WHATSAPP_FROM,
      to: toWhatsApp(phone),
      body: `Hello ${customerName},

You have a pending due of ${dueAmount.toFixed(3)}g at ${SHOP_NAME}.

Please visit us or contact to settle your balance.

Thank you!`,
    });
    return { success: true, sid: message.sid };
  } catch (error) {
    console.error("WhatsApp error:", error);
    return { success: false, error: error instanceof Error ? error.message : String(error) };
  }
}
