import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    // Customer ids are cuid strings in this schema — do NOT parseInt.
    const { id } = await params;

    const orders = await prisma.order.findMany({
      where: { customerId: id },
      include: {
        model: { select: { name: true } },
        employee: { select: { name: true } },
        customer: { select: { name: true, phone: true, city: true, customerCode: true, totalDue: true } },
        // FIX 22: any payments linked to this order, for the bill's due history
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
