import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const completeSchema = z.object({
  finishedWeight: z.number().min(0),
  wastage: z.number().min(0),
  isRework: z.boolean().default(false),
  goldReturnedImmediately: z.boolean().default(false),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const body = await req.json();
    const { finishedWeight, wastage, isRework, goldReturnedImmediately } = completeSchema.parse(body);

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    // Balance is measured against the original (touch-derived) weight.
    const totalWeight = finishedWeight + wastage;
    const orderBalance = totalWeight - existing.weight;
    const newStatus = isRework ? "pending" : "completed";
    // FIX 2: only meaningful when shop owes the customer (negative balance)
    const returnedNow = goldReturnedImmediately && orderBalance < 0;

    const order = await prisma.order.update({
      where: { id },
      // originalBalance is the frozen completion-time anchor for live per-order due
      // (live due = originalBalance − linked payments); never overwritten afterward.
      data: { finishedWeight, wastage, totalWeight, orderBalance, originalBalance: orderBalance, isRework, status: newStatus, goldReturnedImmediately: returnedNow },
    });

    // Adjust customer due only when completing (not on rework).
    // totalDue convention: positive = customer owes shop, negative = shop owes customer.
    // If the excess gold was returned on the spot, this order contributes 0 to due.
    let newTotalDue: number | undefined;
    if (!isRework) {
      const customer = await prisma.customer.findUnique({ where: { id: existing.customerId } });
      if (customer) {
        const dueContribution = returnedNow ? 0 : orderBalance;
        newTotalDue = customer.totalDue + dueContribution;
        await prisma.customer.update({
          where: { id: customer.id },
          data: { totalDue: newTotalDue },
        });
      }
    }

    return NextResponse.json({ data: order, newTotalDue });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
