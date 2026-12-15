import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendWhatsAppDueAlert, sendWhatsAppMessage, buildDueAlertMessage, fetchDueBreakdown } from "@/lib/whatsapp";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const preview: boolean = body.preview === true;

    // Bulk: alert every customer who owes the shop (positive due) AND has a phone.
    if (body.bulk) {
      const allDue = await prisma.customer.findMany({ where: { totalDue: { gt: 0 } } });
      const skipped = allDue.filter((c) => !c.phone).map((c) => c.name);
      const dueCustomers = allDue.filter((c): c is typeof c & { phone: string } => !!c.phone);

      // Preview: don't send — return a sample message + how many will receive one.
      if (preview) {
        const sample = dueCustomers[0];
        const sampleMessage = sample
          ? buildDueAlertMessage(sample.name, sample.totalDue, await fetchDueBreakdown(sample.id))
          : "";
        return NextResponse.json({ count: dueCustomers.length, preview: sampleMessage, skipped });
      }

      const results = await Promise.allSettled(
        dueCustomers.map(async (c) =>
          sendWhatsAppDueAlert(c.phone, c.name, c.totalDue, await fetchDueBreakdown(c.id))
        )
      );
      const sent = results.filter((r) => r.status === "fulfilled" && r.value.success).length;
      // Record the alert timestamp for each customer whose message actually sent.
      const sentIds = dueCustomers
        .filter((_, i) => results[i].status === "fulfilled" && (results[i] as PromiseFulfilledResult<{ success: boolean }>).value.success)
        .map((c) => c.id);
      if (sentIds.length) {
        await prisma.customer.updateMany({ where: { id: { in: sentIds } }, data: { lastWhatsAppAlertAt: new Date() } });
      }
      return NextResponse.json({ sent, failed: results.length - sent, total: results.length, skipped });
    }

    // Single customer by id.
    if (body.customerId) {
      const customer = await prisma.customer.findUnique({ where: { id: body.customerId } });
      if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
      if (customer.totalDue === 0) {
        return NextResponse.json({ error: "Customer has no outstanding due" }, { status: 400 });
      }
      const breakdown = await fetchDueBreakdown(customer.id);

      if (preview) {
        return NextResponse.json({ message: buildDueAlertMessage(customer.name, customer.totalDue, breakdown) });
      }

      // No phone on file → skip (informational, not an error).
      if (!customer.phone) {
        return NextResponse.json({ skipped: true, customerName: customer.name });
      }

      // Honor an operator-edited message body if supplied; otherwise auto-generate.
      const customMessage: string | undefined =
        typeof body.customMessage === "string" && body.customMessage.trim() ? body.customMessage : undefined;
      const result = customMessage
        ? await sendWhatsAppMessage(customer.phone, customMessage)
        : await sendWhatsAppDueAlert(customer.phone, customer.name, customer.totalDue, breakdown);
      if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
      await prisma.customer.update({ where: { id: customer.id }, data: { lastWhatsAppAlertAt: new Date() } });
      return NextResponse.json({ success: true, sid: result.sid });
    }

    // Direct payload.
    const { phone, name, amount } = body;
    if (!phone || !name || typeof amount !== "number") {
      return NextResponse.json({ error: "phone, name and amount are required" }, { status: 400 });
    }
    if (preview) {
      return NextResponse.json({ message: buildDueAlertMessage(name, amount, []) });
    }
    const result = await sendWhatsAppDueAlert(phone, name, amount, []);
    if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
    return NextResponse.json({ success: true, sid: result.sid });
  } catch (error) {
    console.error("send-alert error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
