import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ data: [] }, { status: 200 });

    const payments = await prisma.duePayment.findMany({
      orderBy: { paidAt: "desc" },
      include: {
        customer: { select: { name: true, customerCode: true } },
        relatedOrder: { select: { tokenNo: true } },
      },
    });

    return NextResponse.json({ data: payments });
  } catch (error) {
    console.error("due-payments error:", error);
    return NextResponse.json({ data: [] }, { status: 200 });
  }
}
