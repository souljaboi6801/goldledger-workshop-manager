import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ data: [] }, { status: 200 });

    const orders = await prisma.order.findMany({
      where: { status: { in: ["receiving", "pending"] } },
      include: {
        customer: { select: { name: true, phone: true, city: true, customerCode: true, totalDue: true } },
        model: { select: { name: true } },
        employee: { select: { name: true } },
        duePayments: { select: { amountPaid: true, balanceDue: true, paidAt: true, notes: true }, orderBy: { paidAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ data: orders });
  } catch (error) {
    console.error("receiving-pending error:", error);
    return NextResponse.json({ data: [] }, { status: 200 });
  }
}
