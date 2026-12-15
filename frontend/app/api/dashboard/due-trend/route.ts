import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Monthly due breakdown by DIRECTION for the dashboard chart.
 * For each completed/delivered order, computes the LIVE remaining due (same logic as
 * the bill's Current Due: settled to 0 if gold was returned at delivery, otherwise the
 * order balance reduced by any linked payments), then buckets it by month — positive
 * into "customers owe shop", negative into "shop owes customers".
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const year = parseInt(req.nextUrl.searchParams.get("year") ?? `${new Date().getFullYear()}`, 10);

    const orders = await prisma.order.findMany({
      where: {
        status: { in: ["completed", "delivered"] },
        createdAt: { gte: new Date(year, 0, 1), lte: new Date(year, 11, 31, 23, 59, 59, 999) },
      },
      include: { duePayments: true },
    });

    const monthly = MONTHS.map((month) => ({ month, customersOwe: 0, shopOwes: 0 }));

    for (const o of orders) {
      const raw = o.orderBalance ?? 0;
      const paid = o.duePayments.reduce((s, p) => s + p.amountPaid, 0);
      const remaining = o.goldReturnedImmediately ? 0 : raw - (raw > 0 ? paid : -paid);
      const m = new Date(o.createdAt).getMonth();
      if (remaining > 0.0005) monthly[m].customersOwe += remaining;
      else if (remaining < -0.0005) monthly[m].shopOwes += Math.abs(remaining);
    }

    const totalCustomersOwe = monthly.reduce((s, x) => s + x.customersOwe, 0);
    const totalShopOwes = monthly.reduce((s, x) => s + x.shopOwes, 0);

    return NextResponse.json({ data: monthly, totalCustomersOwe, totalShopOwes });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
