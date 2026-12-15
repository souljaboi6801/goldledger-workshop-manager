import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { buildBatchDeliveryMessage, sendWhatsAppMessage, type BatchDeliveryItem } from "@/lib/whatsapp";

const schema = z.object({ orderIds: z.array(z.string().min(1)).min(1) });

const DONE = ["completed", "delivered"];

/**
 * Delivers a BATCH of items (same bill, finished/delivered together) and sends ONE
 * consolidated WhatsApp message — partial if siblings are still pending, final if this
 * delivers the whole bill. WhatsApp is non-blocking: a send failure never rolls back the
 * delivery updates.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { orderIds } = schema.parse(await req.json());

    const batch = await prisma.order.findMany({
      where: { id: { in: orderIds } },
      include: { model: { select: { name: true } }, customer: true },
      orderBy: { id: "asc" },
    });
    if (batch.length === 0) return NextResponse.json({ error: "No orders found" }, { status: 404 });

    const { billNo, tokenNo, customer } = batch[0];

    // Mark each delivered (given weight = the shared receiving weight).
    await prisma.$transaction(
      batch.map((o) => prisma.order.update({ where: { id: o.id }, data: { status: "delivered", givenWeight: o.weight } }))
    );

    const siblings = await prisma.order.findMany({
      where: { billNo, tokenNo },
      include: { model: { select: { name: true } } },
      orderBy: { id: "asc" },
    });

    const isFinal = siblings.every((s) => s.status === "delivered");
    const givenWeight = siblings[0].weight;
    const cumulativeConsumed = siblings
      .filter((s) => DONE.includes(s.status))
      .reduce((sum, s) => sum + (s.finishedWeight ?? 0) + (s.wastage ?? 0), 0);
    const combinedFinishedWeight = batch.reduce((s, o) => s + (o.finishedWeight ?? 0), 0);
    const combinedWastage = batch.reduce((s, o) => s + (o.wastage ?? 0), 0);
    const finalDue = cumulativeConsumed - givenWeight; // bill balance once everything is in
    const pending = siblings
      .filter((s) => !DONE.includes(s.status))
      .map((s) => ({ modelName: s.model?.name ?? "Item", expectedDelivery: s.expectedDelivery ? s.expectedDelivery.toISOString() : null }));

    const items: BatchDeliveryItem[] = batch.map((o) => ({
      modelName: o.model?.name ?? "Item",
      length: o.length ?? "",
      lengthUnit: o.lengthUnit,
      clip: o.clip ?? "",
      seal: o.seal ?? "",
      finalWeight: o.finalWeight,
    }));

    // Non-blocking WhatsApp (one message for the whole batch).
    let whatsapp: "sent" | "failed" | "skipped" = "skipped";
    if (customer?.phone) {
      try {
        const res = await sendWhatsAppMessage(customer.phone, buildBatchDeliveryMessage(customer.name, {
          billNo, tokenNo, items, combinedFinishedWeight, combinedWastage,
          billGivenWeight: givenWeight, cumulativeConsumed, isFinal, pending, finalDue,
        }));
        whatsapp = res.success ? "sent" : "failed";
      } catch (e) {
        console.error("deliver-batch WhatsApp failed:", e);
        whatsapp = "failed";
      }
    }

    return NextResponse.json({ delivered: batch.length, isFinal, whatsapp, customerName: customer?.name ?? "customer" });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error("deliver-batch error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
