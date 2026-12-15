import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const search = searchParams.get("search") ?? "";
    const from = searchParams.get("from");
    const to = searchParams.get("to");

    const where: Prisma.OrderWhereInput = {
      status: { in: ["completed", "delivered"] },
    };

    if (search.trim()) {
      const or: Prisma.OrderWhereInput[] = [
        { customer: { name: { contains: search, mode: "insensitive" } } },
        { billNo: { contains: search, mode: "insensitive" } },
      ];
      const n = parseInt(search, 10);
      if (!isNaN(n)) or.push({ tokenNo: n });
      where.OR = or;
    }

    if (from || to) {
      where.createdAt = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(`${to}T23:59:59.999`) } : {}),
      };
    }

    const orders = await prisma.order.findMany({
      where,
      include: {
        customer: { select: { id: true, name: true, city: true, phone: true, customerCode: true, totalDue: true } },
        model: { select: { id: true, name: true } },
        employee: { select: { id: true, name: true } },
        // FIX 22: payments linked to this order for the bill's due history
        duePayments: { select: { amountPaid: true, balanceDue: true, paidAt: true, notes: true }, orderBy: { paidAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json({ data: orders });
  } catch (error) {
    console.error("History API error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
