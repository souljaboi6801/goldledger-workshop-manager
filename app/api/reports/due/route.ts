import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Due report grouped by ORDER (one row per order with due activity).
 * Aggregates the linked DuePayment records (relatedOrderId) per order.
 * ?filter=all|pending|cleared (currentBalance computed in JS).
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ data: [] }, { status: 200 });

    const filter = req.nextUrl.searchParams.get("filter") ?? "all";

    const orders = await prisma.order.findMany({
      where: { status: { in: ["completed", "delivered"] }, orderBalance: { not: 0 } },
      include: {
        customer: { select: { name: true, phone: true, city: true, customerCode: true } },
        model: { select: { name: true } },
        employee: { select: { name: true } },
        duePayments: { orderBy: { paidAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    const data = orders.map((o) => {
      const totalPaid = o.duePayments.reduce((sum, p) => sum + p.amountPaid, 0);
      const last = [...o.duePayments].sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime())[0];
      return {
        id: o.id,
        tokenNo: o.tokenNo,
        billNo: o.billNo,
        customerName: o.customer?.name ?? "—",
        customerCode: o.customer?.customerCode ?? null,
        originalDue: o.orderBalance,
        totalPaid,
        currentBalance: o.orderBalance - totalPaid,
        lastPaymentDate: last?.paidAt ?? null,
        order: o, // full order for the bill view
      };
    });

    const filtered = filter === "pending"
      ? data.filter((d) => Math.abs(d.currentBalance) > 0.0005)
      : filter === "cleared"
      ? data.filter((d) => Math.abs(d.currentBalance) <= 0.0005)
      : data;

    return NextResponse.json({ data: filtered });
  } catch (error) {
    console.error("reports/due error:", error);
    return NextResponse.json({ data: [] }, { status: 200 });
  }
}
