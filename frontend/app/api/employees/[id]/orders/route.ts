import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    // Employee ids are cuid strings in this schema — do NOT parseInt.
    const { id } = await params;

    const orders = await prisma.order.findMany({
      where: { employeeId: id },
      include: {
        customer: { select: { name: true, phone: true, city: true, customerCode: true, totalDue: true } },
        model: { select: { name: true } },
        employee: { select: { name: true } },
        duePayments: { select: { amountPaid: true, balanceDue: true, paidAt: true, notes: true }, orderBy: { paidAt: "asc" } },
      },
      orderBy: { createdAt: "desc" },
    });

    return NextResponse.json(orders);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
