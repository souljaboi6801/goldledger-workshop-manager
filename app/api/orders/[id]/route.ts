import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const updateSchema = z.object({
  contactNo: z.string().optional(),
  customerId: z.string().optional(),
  modelId: z.string().nullable().optional(),
  weight: z.number().min(0).optional(),
  fineness: z.number().min(0).optional(),
  fullTouch: z.number().min(0).optional(),
  halfTouch: z.number().min(0).optional(),
  touchMode: z.string().nullable().optional(),
  touchValue: z.number().min(0).nullable().optional(),
  touchType: z.string().nullable().optional(),
  customPurity: z.number().nullable().optional(),
  length: z.number().min(0).optional(),
  lengthUnit: z.string().optional(),
  clip: z.string().optional(),
  phoneOrder: z.boolean().optional(),
  seal: z.string().optional(),
  finalWeight: z.number().min(0).optional(),
  balance: z.number().min(0).optional(),
  wastage: z.number().min(0).optional(),
  makingCharges: z.number().min(0).optional(),
  expectedDelivery: z.string().nullable().optional(),
  finishedWeight: z.number().nullable().optional(),
  totalWeight: z.number().nullable().optional(),
  givenWeight: z.number().nullable().optional(),
  orderBalance: z.number().optional(),
  employeeId: z.string().nullable().optional(),
  status: z.string().optional(),
  isRework: z.boolean().optional(),
  remarks: z.string().optional(),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    await requireAuth();
    const { id } = await params;
    const body = await req.json();
    const data = updateSchema.parse(body);

    const order = await prisma.order.update({
      where: { id },
      data: {
        ...data,
        expectedDelivery: data.expectedDelivery ? new Date(data.expectedDelivery) : undefined,
        modelId: data.modelId ?? undefined,
        employeeId: data.employeeId ?? undefined,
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
    return NextResponse.json({ message: "Deleted" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
