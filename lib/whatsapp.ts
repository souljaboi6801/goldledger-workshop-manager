const TWILIO_ACCOUNT_SID = process.env.TWILIO_ACCOUNT_SID!;
const TWILIO_AUTH_TOKEN = process.env.TWILIO_AUTH_TOKEN!;
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM!;
const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Gold Jewellery Shop";

export async function sendWhatsAppDueAlert(
  phone: string,
  name: string,
  amount: number
): Promise<{ success: boolean; error?: string }> {
  const cleanPhone = phone.replace(/\D/g, "");
  const toNumber = cleanPhone.startsWith("91")
    ? `whatsapp:+${cleanPhone}`
    : `whatsapp:+91${cleanPhone}`;

  const body = `Hello ${name}, you have a pending due of ₹${amount.toLocaleString("en-IN")} at ${SHOP_NAME}. Please visit or contact us. Thank you!`;

  const url = `https://api.twilio.com/2010-04-01/Accounts/${TWILIO_ACCOUNT_SID}/Messages.json`;
  const credentials = Buffer.from(
    `${TWILIO_ACCOUNT_SID}:${TWILIO_AUTH_TOKEN}`
  ).toString("base64");

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Authorization": `Basic ${credentials}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        From: TWILIO_WHATSAPP_FROM,
        To: toNumber,
        Body: body,
      }).toString(),
    });

    if (!response.ok) {
      const error = await response.json();
      return { success: false, error: error.message ?? "Failed to send WhatsApp message" };
    }

    return { success: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return { success: false, error: message };
  }
}
