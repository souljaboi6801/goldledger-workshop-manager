import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendWhatsAppDueAlert } from "@/lib/whatsapp";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();

    // Bulk: alert every customer who owes the shop (positive due).
    if (body.bulk) {
      const dueCustomers = await prisma.customer.findMany({ where: { totalDue: { gt: 0 } } });
      const results = await Promise.allSettled(
        dueCustomers.map((c) => sendWhatsAppDueAlert(c.phone, c.name, c.totalDue))
      );
      const sent = results.filter((r) => r.status === "fulfilled" && r.value.success).length;
      return NextResponse.json({ sent, failed: results.length - sent, total: results.length });
    }

    // Single customer by id.
    if (body.customerId) {
      const customer = await prisma.customer.findUnique({ where: { id: body.customerId } });
      if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });
      if (customer.totalDue <= 0) {
        return NextResponse.json({ error: "Customer has no outstanding due" }, { status: 400 });
      }
      const result = await sendWhatsAppDueAlert(customer.phone, customer.name, customer.totalDue);
      if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
      return NextResponse.json({ success: true, sid: result.sid });
    }

    // Direct payload.
    const { phone, name, amount } = body;
    if (!phone || !name || typeof amount !== "number") {
      return NextResponse.json({ error: "phone, name and amount are required" }, { status: 400 });
    }
    const result = await sendWhatsAppDueAlert(phone, name, amount);
    if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
    return NextResponse.json({ success: true, sid: result.sid });
  } catch (error) {
    console.error("send-alert error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
