import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const orderUpdateSchema = z.object({
  status: z.enum(["receiving", "pending", "processing", "completed", "delivery", "due"]).optional(),
  advancePaid: z.number().min(0).optional(),
  dueAmount: z.number().min(0).optional(),
  totalAmount: z.number().positive().optional(),
  deliveryDate: z.string().nullable().optional(),
  notes: z.string().optional(),
  employeeId: z.string().optional().nullable(),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    const { id } = await params;
    const body = await req.json();
    const data = orderUpdateSchema.parse(body);

    const order = await prisma.order.update({
      where: { id },
      data: {
        ...data,
        deliveryDate: data.deliveryDate ? new Date(data.deliveryDate) : undefined,
      },
      include: { customer: true, model: true, employee: true },
    });

    return NextResponse.json({ data: order });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    const { id } = await params;
    await prisma.order.delete({ where: { id } });
    return NextResponse.json({ message: "Deleted successfully" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
