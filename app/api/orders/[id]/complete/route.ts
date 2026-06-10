import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const completeSchema = z.object({
  finishedWeight: z.number().min(0),
  wastage: z.number().min(0),
  isRework: z.boolean().default(false),
  applyFromDue: z.number().min(0).default(0),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const body = await req.json();
    const { finishedWeight, wastage, isRework, applyFromDue } = completeSchema.parse(body);

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const totalWeight = finishedWeight + wastage;
    const orderBalance = totalWeight - existing.weight;
    const newStatus = isRework ? "pending" : "completed";

    const order = await prisma.order.update({
      where: { id },
      data: { finishedWeight, wastage, totalWeight, orderBalance, isRework, status: newStatus },
    });

    // Adjust customer due only when completing (not on rework).
    // totalDue convention: positive = customer owes shop, negative = shop owes customer.
    // Applied credit (only meaningful when shop owes, i.e. due < 0) moves the balance
    // toward zero, so it is ADDED; the new order's balance is also added.
    //   newDue = currentDue + applied + orderBalance
    let newTotalDue: number | undefined;
    if (!isRework) {
      const customer = await prisma.customer.findUnique({ where: { id: existing.customerId } });
      if (customer) {
        newTotalDue = customer.totalDue + applyFromDue + orderBalance;

        await prisma.customer.update({
          where: { id: customer.id },
          data: { totalDue: newTotalDue },
        });

        // Record a DuePayment entry when credit was applied during completion.
        if (applyFromDue > 0) {
          await prisma.duePayment.create({
            data: {
              customerId: customer.id,
              previousDue: customer.totalDue,
              amountPaid: applyFromDue,
              balanceDue: newTotalDue,
              notes: `Credit applied during order completion - Token #${existing.tokenNo}`,
            },
          });
        }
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
