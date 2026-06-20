import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Returns ALL Order rows sharing one billNo + tokenNo (a multi-item bill) so the
 * caller can render a single consolidated bill. Single-item orders simply return
 * an array of length 1.
 */
export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const billNo = searchParams.get("billNo");
    const tokenNo = searchParams.get("tokenNo");
    if (!billNo || !tokenNo) {
      return NextResponse.json({ error: "billNo and tokenNo are required" }, { status: 400 });
    }

    const items = await prisma.order.findMany({
      where: { billNo, tokenNo: parseInt(tokenNo, 10) },
      include: {
        customer: true,
        model: true,
        employee: true,
        duePayments: { orderBy: { paidAt: "asc" } },
      },
      orderBy: { id: "asc" }, // SAME ordering as complete-batch → primary = items[0]
    });

    if (items.length === 0) {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    return NextResponse.json({ items });
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
