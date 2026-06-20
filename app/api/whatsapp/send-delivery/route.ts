import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendDeliveryNotification } from "@/lib/whatsapp";

const schema = z.object({ orderId: z.string().min(1) });

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { orderId } = schema.parse(await req.json());

    const order = await prisma.order.findUnique({
      where: { id: orderId },
      include: { customer: true, model: { select: { name: true } } },
    });
    if (!order) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    // No phone on file → skip WhatsApp (informational, not an error).
    if (!order.customer.phone) {
      return NextResponse.json({ skipped: true, customerName: order.customer.name });
    }

    const result = await sendDeliveryNotification(order.customer.phone, order.customer.name, {
      tokenNo: order.tokenNo,
      billNo: order.billNo,
      modelName: order.model?.name ?? "—",
      givenWeight: order.weight,
      finishedWeight: order.finishedWeight ?? 0,
      wastage: order.wastage,
      totalWeight: order.totalWeight ?? 0,
      balance: order.orderBalance,
    });

    if (!result.success) return NextResponse.json({ error: result.error }, { status: 500 });
    return NextResponse.json({ success: true, sid: result.sid, customerName: order.customer.name });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error("send-delivery error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
