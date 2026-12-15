import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const schema = z.object({
  orderIds: z.array(z.string().min(1)).min(1),
  finishedWeight: z.number().min(0),
  wastage: z.number().min(0),
  isRework: z.boolean().default(false),
  goldReturnedImmediately: z.boolean().default(false),
});

/**
 * Completes a BATCH of items (a subset of a bill that the goldsmith finished together,
 * weighed as one). The combined finishedWeight/wastage is stored on the batch's
 * lowest-id row; the other rows in the batch get 0 (so SUM across the bill counts each
 * batch once). Due is DEFERRED until the bill's LAST batch completes — only then is the
 * bill-level balance computed (total consumed vs the shared given weight) and the
 * customer's totalDue updated, once for the whole bill.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { orderIds, finishedWeight, wastage, isRework, goldReturnedImmediately } = schema.parse(await req.json());

    const batch = await prisma.order.findMany({ where: { id: { in: orderIds } }, orderBy: { id: "asc" } });
    if (batch.length === 0) return NextResponse.json({ error: "No orders found" }, { status: 404 });

    const { billNo, tokenNo, customerId } = batch[0];
    const newStatus = isRework ? "pending" : "completed";
    const batchTotal = finishedWeight + wastage;

    // Store this batch's combined figures on its lowest-id row; zero the rest of the batch.
    await prisma.$transaction(
      batch.map((order, index) =>
        prisma.order.update({
          where: { id: order.id },
          data: {
            finishedWeight: index === 0 ? finishedWeight : 0,
            wastage: index === 0 ? wastage : 0,
            totalWeight: index === 0 ? batchTotal : 0,
            isRework,
            status: newStatus,
          },
        })
      )
    );

    // Re-read ALL siblings of the bill to decide if this was the last batch.
    const siblings = await prisma.order.findMany({ where: { billNo, tokenNo }, orderBy: { id: "asc" } });
    const isLastBatch = !isRework && siblings.every((s) => s.status === "completed" || s.status === "delivered");

    let newTotalDue: number | undefined;
    let billBalance: number | undefined;
    if (isLastBatch) {
      // Bill-level due, computed once: total consumed across every batch vs given weight.
      const sumFinished = siblings.reduce((s, o) => s + (o.finishedWeight ?? 0), 0);
      const sumWastage = siblings.reduce((s, o) => s + (o.wastage ?? 0), 0);
      const totalConsumed = sumFinished + sumWastage;
      const givenWeight = siblings[0].weight; // shared/locked across the bill
      billBalance = totalConsumed - givenWeight;
      const returnedNow = goldReturnedImmediately && billBalance < 0;
      const billPrimaryId = siblings[0].id; // lowest id overall = the bill's primary

      const customer = await prisma.customer.findUnique({ where: { id: customerId } });
      const dueContribution = returnedNow ? 0 : billBalance;
      newTotalDue = (customer?.totalDue ?? 0) + dueContribution;

      await prisma.$transaction([
        prisma.order.update({
          where: { id: billPrimaryId },
          data: { orderBalance: billBalance, originalBalance: billBalance, goldReturnedImmediately: returnedNow },
        }),
        ...(customer ? [prisma.customer.update({ where: { id: customer.id }, data: { totalDue: newTotalDue } })] : []),
      ]);
    }

    const completedCount = siblings.filter((s) => s.status === "completed" || s.status === "delivered").length;
    return NextResponse.json({
      success: true,
      count: batch.length,
      isLastBatch,
      deferred: !isLastBatch,
      completedCount,
      totalCount: siblings.length,
      newTotalDue,
      billBalance,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    console.error("complete-batch error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
