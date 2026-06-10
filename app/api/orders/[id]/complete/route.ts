import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const completeSchema = z.object({
  finishedWeight: z.number().min(0),
  wastage: z.number().min(0),
  isRework: z.boolean().default(false),
});

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const body = await req.json();
    const { finishedWeight, wastage, isRework } = completeSchema.parse(body);

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const totalWeight = finishedWeight + wastage;
    const orderBalance = totalWeight - existing.weight;
    const newStatus = isRework ? "pending" : "completed";

    const order = await prisma.order.update({
      where: { id },
      data: { finishedWeight, wastage, totalWeight, orderBalance, isRework, status: newStatus },
    });

    // Add orderBalance to customer's totalDue only when completing (not rework)
    if (!isRework && orderBalance > 0) {
      await prisma.customer.update({
        where: { id: existing.customerId },
        data: { totalDue: { increment: orderBalance } },
      });
    }

    return NextResponse.json({ data: order });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
