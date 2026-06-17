import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const itemSchema = z.object({
  modelId: z.string().optional().nullable(),
  weight: z.number().min(0).default(0),
  fineness: z.number().min(0).default(0),
  halfTouch: z.number().min(0).default(0),
  fullTouch: z.number().min(0).default(0),
  length: z.number().min(0).default(0),
  lengthUnit: z.string().default("INCH"),
  clip: z.string().optional().default(""),
  seal: z.string().optional().default(""),
  finalWeight: z.number().min(0).default(0),
  wastage: z.number().min(0).default(0),
  makingCharges: z.number().min(0).default(0),
  phoneOrder: z.boolean().default(false),
});

const bulkSchema = z.object({
  customerId: z.string().min(1),
  tokenNo: z.number().int().positive(),
  billNo: z.string().min(1),
  contactNo: z.string().min(1),
  recDate: z.string().optional().nullable(),
  expectedDelivery: z.string().optional().nullable(),
  items: z.array(itemSchema).min(1, "At least one item is required"),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
  return user;
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();
    const { customerId, tokenNo, billNo, contactNo, recDate, expectedDelivery, items } =
      bulkSchema.parse(body);

    const rec = recDate ? new Date(recDate) : new Date();
    const exp = expectedDelivery ? new Date(expectedDelivery) : null;

    // All items share the same tokenNo + billNo (multi-model single order).
    const createdOrders = await prisma.$transaction(
      items.map((item) =>
        prisma.order.create({
          data: {
            tokenNo,
            billNo,
            customerId,
            contactNo,
            recDate: rec,
            modelId: item.modelId || null,
            weight: item.weight,
            fineness: item.fineness,
            halfTouch: item.halfTouch,
            fullTouch: item.fullTouch,
            touchMode: item.halfTouch > 0 ? "half" : item.fullTouch > 0 ? "full" : null,
            length: item.length,
            lengthUnit: item.lengthUnit,
            clip: item.clip,
            seal: item.seal,
            finalWeight: item.finalWeight,
            wastage: item.wastage,
            makingCharges: item.makingCharges,
            phoneOrder: item.phoneOrder,
            expectedDelivery: exp,
            status: "pending",
          },
        })
      )
    );

    return NextResponse.json({ success: true, count: createdOrders.length, orders: createdOrders });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: error.issues }, { status: 400 });
    }
    console.error("Bulk submit error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ success: false, error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
