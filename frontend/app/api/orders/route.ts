import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const orderSchema = z.object({
  tokenNo: z.number().int().positive(),
  billNo: z.string().min(1),
  recDate: z.string().optional(),
  contactNo: z.string().min(1),
  customerId: z.string().min(1),
  modelId: z.string().optional().nullable(),
  weight: z.number().min(0),
  fineness: z.number().min(0),
  fullTouch: z.number().min(0),
  halfTouch: z.number().min(0),
  touchMode: z.string().optional(),
  touchValue: z.number().min(0).optional(),
  touchType: z.string().optional(),
  customPurity: z.number().nullable().optional(),
  length: z.string().optional().default(""),
  lengthUnit: z.string().default("INCH"),
  clip: z.string().optional(),
  phoneOrder: z.boolean().default(false),
  seal: z.string().optional(),
  finalWeight: z.number().min(0),
  balance: z.number().min(0),
  wastage: z.number().min(0),
  makingCharges: z.number().min(0),
  expectedDelivery: z.string().optional().nullable(),
  remarks: z.string().optional(),
  status: z.string().default("receiving"),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function GET(req: NextRequest) {
  try {
    await requireAuth();
    const { searchParams } = new URL(req.url);
    const status = searchParams.get("status");
    const search = searchParams.get("search") ?? "";

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (search) {
      where.customer = { name: { contains: search, mode: "insensitive" } };
    }

    const orders = await prisma.order.findMany({
      where,
      include: { customer: true, model: true, employee: true },
      orderBy: { tokenNo: "desc" },
    });

    return NextResponse.json({ data: orders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();
    const data = orderSchema.parse(body);

    const order = await prisma.order.create({
      data: {
        ...data,
        recDate: data.recDate ? new Date(data.recDate) : new Date(),
        expectedDelivery: data.expectedDelivery ? new Date(data.expectedDelivery) : null,
        modelId: data.modelId || null,
      },
      include: { customer: true, model: true, employee: true },
    });

    return NextResponse.json({ data: order }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
