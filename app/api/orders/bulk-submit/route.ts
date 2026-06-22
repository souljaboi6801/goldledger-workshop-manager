import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendReceivingConfirmation, type ReceivingItem } from "@/lib/whatsapp";

const itemSchema = z.object({
  modelId: z.string().optional().nullable(),
  weight: z.number().min(0).default(0),
  fineness: z.number().min(0).default(0),
  halfTouch: z.number().min(0).default(0),
  fullTouch: z.number().min(0).default(0),
  touchValue: z.number().min(0).default(0),
  touchType: z.string().default("half"),
  customPurity: z.number().nullable().default(null),
  length: z.number().min(0).default(0),
  lengthUnit: z.string().default("INCH"),
  clip: z.string().optional().default(""),
  seal: z.string().optional().default(""),
  finalWeight: z.number().min(0).default(0),
  wastage: z.number().min(0).default(0),
  makingCharges: z.number().min(0).default(0),
  phoneOrder: z.boolean().default(false),
  remarks: z.string().optional().default(""),
  expectedDelivery: z.string().optional().nullable(),
});

const bulkSchema = z.object({
  customerId: z.string().min(1),
  tokenNo: z.number().int().positive(),
  billNo: z.string().min(1),
  // Optional — customers may have no phone (phone field is nullable). Empty → "".
  contactNo: z.string().optional().default(""),
  recDate: z.string().optional().nullable(),
  expectedDelivery: z.string().optional().nullable(),
  weightRemarks: z.string().optional().nullable(),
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
    const { customerId, tokenNo, billNo, contactNo, recDate, expectedDelivery, weightRemarks, items } =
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
            touchMode: item.touchType === "full" ? "full" : item.touchType === "half" ? "half" : null,
            touchValue: item.touchValue,
            touchType: item.touchType,
            customPurity: item.customPurity,
            length: item.length,
            lengthUnit: item.lengthUnit,
            clip: item.clip,
            seal: item.seal,
            finalWeight: item.finalWeight,
            wastage: item.wastage,
            makingCharges: item.makingCharges,
            phoneOrder: item.phoneOrder,
            remarks: item.remarks || null,
            weightRemarks: weightRemarks || null,
            // PER-ITEM expected delivery (falls back to a bill-level value if sent).
            expectedDelivery: item.expectedDelivery ? new Date(item.expectedDelivery) : exp,
            status: "pending",
          },
        })
      )
    );

    // FIX 17: auto WhatsApp receiving confirmation (non-blocking — order is saved regardless)
    let whatsapp: "sent" | "skipped" | "failed" = "skipped";
    try {
      const customer = await prisma.customer.findUnique({ where: { id: customerId } });
      if (customer?.phone) {
        const modelIds = items.map((i) => i.modelId).filter(Boolean) as string[];
        const models = modelIds.length
          ? await prisma.model.findMany({ where: { id: { in: modelIds } }, select: { id: true, name: true } })
          : [];
        const nameOf = (id: string | null | undefined) => models.find((m) => m.id === id)?.name ?? "—";
        const waItems: ReceivingItem[] = items.map((i) => ({
          modelName: nameOf(i.modelId),
          fineness: i.fineness, touchType: i.touchType, touchValue: i.touchValue, customPurity: i.customPurity,
          weight: i.weight, length: i.length, lengthUnit: i.lengthUnit,
          clip: i.clip ?? "", seal: i.seal ?? "",
          finalWeight: i.finalWeight, wastage: i.wastage, makingCharges: i.makingCharges,
          expectedDelivery: i.expectedDelivery ?? expectedDelivery ?? null,
        }));
        const res = await sendReceivingConfirmation(
          customer.phone, customer.name, billNo, tokenNo, waItems,
          // per-item dates now; show the first item's date on the bill-level message
          items[0]?.expectedDelivery ?? expectedDelivery ?? null,
        );
        whatsapp = res.success ? "sent" : "failed";
      }
    } catch (e) {
      console.error("Receiving confirmation send failed:", e);
      whatsapp = "failed";
    }

    return NextResponse.json({ success: true, count: createdOrders.length, orders: createdOrders, whatsapp });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ success: false, error: error.issues }, { status: 400 });
    }
    console.error("Bulk submit error:", error);
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ success: false, error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
