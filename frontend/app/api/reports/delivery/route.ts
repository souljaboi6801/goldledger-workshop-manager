import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Delivery Report data source. Returns orders filtered by their expected-delivery
 * date (inclusive range), or the overdue set (expected date in the past and not yet
 * delivered). Each order includes customer / model / employee for the report table.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ data: [] }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const from = searchParams.get("from");
    const to = searchParams.get("to");
    const overdue = searchParams.get("overdue") === "true";

    const where: Record<string, unknown> = {};

    if (overdue) {
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      where.expectedDelivery = { lt: startOfToday };
      where.status = { not: "delivered" };
    } else {
      const range: Record<string, Date> = {};
      if (from) range.gte = new Date(`${from}T00:00:00.000`);
      if (to) range.lte = new Date(`${to}T23:59:59.999`);
      // Only orders that actually have an expected-delivery date.
      where.expectedDelivery = Object.keys(range).length ? range : { not: null };
    }

    const orders = await prisma.order.findMany({
      where,
      include: { customer: true, model: true, employee: true },
      orderBy: { expectedDelivery: "asc" },
    });

    return NextResponse.json({ data: orders ?? [] });
  } catch (error) {
    console.error("Delivery report API error:", error);
    return NextResponse.json({ data: [] }, { status: 200 });
  }
}
