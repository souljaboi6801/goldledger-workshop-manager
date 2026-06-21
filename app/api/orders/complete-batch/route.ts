import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const schema = z.object({
  billNo: z.string().min(1),
  tokenNo: z.number(),
  finishedWeight: z.number().min(0),
  wastage: z.number().min(0),
  isRework: z.boolean().default(false),
  goldReturnedImmediately: z.boolean().default(false),
});

/**
 * Completes ALL Order rows sharing one billNo + tokenNo (a multi-item bill) as a
 * single batch. The goldsmith finishes every piece from the same gold together, so
 * one finishedWeight/wastage applies to the whole batch. To avoid double-counting the
 * due across the item rows, only the FIRST row carries the consolidated completion
 * figures (and orderBalance); the rest move to the new status with zeroed figures.
 */
export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { billNo, tokenNo, finishedWeight, wastage, isRework, goldReturnedImmediately } = schema.parse(body);

    // id ASC = deterministic primary record (orders[0]) used consistently when
    // SAVING here and when READING in bill-group / table grouping.
    const orders = await prisma.order.findMany({
      where: { billNo, tokenNo },
      orderBy: { id: "asc" },
    });
    if (orders.length === 0) return NextResponse.json({ error: "No orders found for this bill/token" }, { status: 404 });

    const totalWeight = finishedWeight + wastage;
    const weightOriginal = orders[0].weight; // locked & identical across items
    const orderBalance = totalWeight - weightOriginal;
    const newStatus = isRework ? "pending" : "completed";
    const returnedNow = goldReturnedImmediately && orderBalance < 0;

    await prisma.$transaction(
      orders.map((order, index) =>
        prisma.order.update({
          where: { id: order.id },
          data: {
            finishedWeight: index === 0 ? finishedWeight : 0,
            wastage: index === 0 ? wastage : 0,
            totalWeight: index === 0 ? totalWeight : 0,
            orderBalance: index === 0 ? orderBalance : 0,
            originalBalance: index === 0 ? orderBalance : 0,
            isRework,
            status: newStatus,
            goldReturnedImmediately: index === 0 ? returnedNow : false,
          },
        })
      )
    );

    // Adjust customer due once, from the consolidated balance only (no double-count).
    let newTotalDue: number | undefined;
    if (!isRework) {
      const customer = await prisma.customer.findUnique({ where: { id: orders[0].customerId } });
      if (customer) {
        const dueContribution = returnedNow ? 0 : orderBalance;
        newTotalDue = customer.totalDue + dueContribution;
        await prisma.customer.update({
          where: { id: customer.id },
          data: { totalDue: newTotalDue },
        });
      }
    }

    return NextResponse.json({ success: true, count: orders.length, newTotalDue });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
