import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendDueUpdateMessage } from "@/lib/send-due-update";

const schema = z.object({
  amount: z.number().positive("Amount must be positive"),
  note: z.string().optional(),
});

/**
 * Add Weight — the customer brings additional gold for an existing order.
 *  - receiving/pending/processing: due isn't locked yet, so just grow order.weight.
 *  - completed/delivered: due was already locked in, so apply a DELTA to the
 *    customer's balance (newTotalDue = totalDue - amount) and record a DuePayment —
 *    never re-run the full balance formula (would double-count wastage/finished).
 * ALWAYS writes an ActivityLog entry.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const { amount, note } = schema.parse(await req.json());

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const previousWeight = existing.weight;
    const newWeight = previousWeight + amount;
    const locked = ["completed", "delivered"].includes(existing.status);

    let previousTotalDue: number | null = null;
    let newTotalDue: number | null = null;
    let dueChanged = false;

    if (locked) {
      const customer = await prisma.customer.findUnique({ where: { id: existing.customerId } });
      if (customer) {
        previousTotalDue = customer.totalDue;
        newTotalDue = customer.totalDue - amount;
        dueChanged = true;
        await prisma.$transaction([
          // Per-order due is now computed live as (originalBalance − linked payments),
          // and this creates a DuePayment below, so we must NOT also touch the balance
          // field here (that would double-count the delta).
          prisma.order.update({ where: { id }, data: { weight: newWeight } }),
          prisma.customer.update({ where: { id: customer.id }, data: { totalDue: newTotalDue } }),
          prisma.duePayment.create({
            data: {
              customerId: customer.id,
              relatedOrderId: existing.id,
              previousDue: previousTotalDue,
              amountPaid: amount,
              balanceDue: newTotalDue,
              notes: note?.trim()
                ? `${note.trim()} (added after completion via Edit Orders)`
                : "Added after completion via Edit Orders",
            },
          }),
        ]);
      } else {
        await prisma.order.update({ where: { id }, data: { weight: newWeight } });
      }
    } else {
      await prisma.order.update({ where: { id }, data: { weight: newWeight } });
    }

    await prisma.activityLog.create({
      data: {
        action: "weight_added",
        entityType: "order",
        entityId: existing.id,
        description: `Added ${amount.toFixed(3)}g to Bill ${existing.billNo} / Token ${existing.tokenNo}${note?.trim() ? ` — ${note.trim()}` : ""}`,
        metadata: { previousWeight, newWeight, amount, previousTotalDue, newTotalDue, status: existing.status },
      },
    });

    // Auto WhatsApp confirmation when the due actually changed (completed/delivered),
    // non-blocking — the weight/payment is already saved above.
    let whatsapp: "sent" | "failed" | "skipped" | "none" = "none";
    let customerName: string | undefined;
    if (dueChanged && previousTotalDue != null && newTotalDue != null) {
      const r = await sendDueUpdateMessage({
        customerId: existing.customerId,
        amountPaid: amount,
        balanceDue: newTotalDue,
        relatedOrderId: existing.id,
      });
      whatsapp = r.whatsapp;
      customerName = r.customerName;
    }

    return NextResponse.json({ previousWeight, newWeight, dueChanged, oldDue: previousTotalDue, newDue: newTotalDue, whatsapp, customerName });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error("Add Weight failed:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
