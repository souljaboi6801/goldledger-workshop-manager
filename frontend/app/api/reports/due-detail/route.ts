import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
}

/**
 * Due report: per-customer outstanding due with a combined history of
 * order balances + payments, plus top summary metrics.
 */
export async function GET() {
  try {
    await requireAuth();

    const customers = await prisma.customer.findMany({
      where: { totalDue: { gt: 0 } },
      orderBy: { totalDue: "desc" },
      include: {
        orders: {
          where: { orderBalance: { not: 0 }, status: { in: ["completed", "delivered"] } },
          select: { id: true, tokenNo: true, billNo: true, orderBalance: true, createdAt: true, status: true, model: { select: { name: true } } },
          orderBy: { createdAt: "desc" },
        },
        duePayments: {
          select: { id: true, amountPaid: true, balanceDue: true, paidAt: true, notes: true },
          orderBy: { paidAt: "desc" },
        },
      },
    });

    const totalOutstanding = customers.reduce((s, c) => s + c.totalDue, 0);

    // Oldest unpaid due = earliest createdAt among contributing orders.
    let oldest: Date | null = null;
    for (const c of customers) {
      for (const o of c.orders) {
        if (!oldest || new Date(o.createdAt) < oldest) oldest = new Date(o.createdAt);
      }
    }

    // This month's collected = sum of payments this calendar month.
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
    const collectedAgg = await prisma.duePayment.aggregate({
      where: { paidAt: { gte: monthStart }, amountPaid: { gt: 0 } },
      _sum: { amountPaid: true },
    });

    return NextResponse.json({
      data: customers,
      summary: {
        totalOutstanding,
        customersWithDue: customers.length,
        oldestDue: oldest ? oldest.toISOString() : null,
        collectedThisMonth: collectedAgg._sum.amountPaid ?? 0,
      },
    });
  } catch (error) {
    console.error("due-detail error:", error);
    return NextResponse.json({ data: [], summary: { totalOutstanding: 0, customersWithDue: 0, oldestDue: null, collectedThisMonth: 0 } }, { status: 200 });
  }
}
