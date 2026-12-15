import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendReceivingConfirmation, type ReceivingItem } from "@/lib/whatsapp";

/**
 * Quick Edit — overwrites whichever editable fields were sent, with NO ActivityLog
 * entry and NO automatic recalculation of the customer's due balance. If the
 * completion weight fields change, only the order-level totalWeight/orderBalance
 * snapshot is kept coherent; customer.totalDue is intentionally left untouched
 * (the UI warns the operator about this).
 */
const editSchema = z.object({
  billNo: z.string().trim().min(1).optional(),
  contactNo: z.string().optional(),
  modelId: z.string().nullable().optional(),
  employeeId: z.string().nullable().optional(),
  weight: z.number().min(0).optional(),
  fineness: z.number().min(0).optional(),
  touchType: z.enum(["half", "full", "purity"]).optional(),
  touchValue: z.number().min(0).optional(),
  customPurity: z.number().min(0).nullable().optional(),
  length: z.string().nullable().optional(),
  lengthUnit: z.enum(["INCH", "PIDI", "SIZE", "Plastic Size", "Steel Size"]).optional(),
  finalWeight: z.number().min(0).optional(),
  finishedWeight: z.number().min(0).optional(),
  wastage: z.number().min(0).optional(),
  totalWeight: z.number().optional(),
  orderBalance: z.number().optional(),
  processingConfirmed: z.boolean().optional(),
  isRework: z.boolean().optional(),
  expectedDelivery: z.string().nullable().optional(),
  goldReturnedImmediately: z.boolean().optional(),
  remarks: z.string().nullable().optional(),
  weightRemarks: z.string().nullable().optional(),
});

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const body = await req.json();
    const data = editSchema.parse(body);

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) return NextResponse.json({ error: "Order not found" }, { status: 404 });

    const update: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(data)) {
      if (v === undefined) continue;
      if (k === "expectedDelivery") { update.expectedDelivery = v ? new Date(v as string) : null; continue; }
      update[k] = v;
    }
    if (data.processingConfirmed === true && existing.processingConfirmed === false) {
      update.processingConfirmedAt = new Date();
    }
    // totalWeight and orderBalance are saved exactly as sent (admin may override the
    // computed values) — NO cascade to customer.totalDue (the UI warns about this).

    // Multi-item bills share billNo + tokenNo across sibling rows — renaming the bill
    // on one item must rename it on every sibling too, or the bill fragments in two.
    if (data.billNo && data.billNo !== existing.billNo) {
      await prisma.order.updateMany({
        where: { billNo: existing.billNo, tokenNo: existing.tokenNo, id: { not: existing.id } },
        data: { billNo: data.billNo },
      });
    }

    const order = await prisma.order.update({ where: { id }, data: update });

    // Resend the (now corrected) receiving confirmation ONLY while the bill is still in
    // Receiving/Pending — so the customer sees fixed details. Non-blocking: a send failure
    // never fails the save. Skipped entirely for Processing/Completed/Delivered.
    let whatsapp: "sent" | "failed" | "skipped" | "none" = "none";
    if (order.status === "receiving" || order.status === "pending") {
      whatsapp = "skipped";
      try {
        const customer = await prisma.customer.findUnique({ where: { id: order.customerId } });
        if (customer?.phone) {
          // Rebuild the whole bill (all sibling items share billNo + tokenNo) so the
          // corrected message has the same structure as the original confirmation.
          const siblings = await prisma.order.findMany({
            where: { billNo: order.billNo, tokenNo: order.tokenNo },
            include: { model: { select: { name: true } } },
            orderBy: { id: "asc" },
          });
          const waItems: ReceivingItem[] = siblings.map((s) => ({
            modelName: s.model?.name ?? "—",
            fineness: s.fineness, touchType: s.touchType ?? "half", touchValue: s.touchValue ?? 0, customPurity: s.customPurity,
            weight: s.weight, length: s.length ?? "", lengthUnit: s.lengthUnit,
            clip: s.clip ?? "", seal: s.seal ?? "",
            finalWeight: s.finalWeight, wastage: s.wastage, makingCharges: s.makingCharges,
            expectedDelivery: s.expectedDelivery ? s.expectedDelivery.toISOString() : null,
          }));
          const res = await sendReceivingConfirmation(
            customer.phone, customer.name, order.billNo, order.tokenNo, waItems, null, true,
          );
          whatsapp = res.success ? "sent" : "failed";
        }
      } catch (e) {
        console.error("Corrected receiving confirmation send failed:", e);
        whatsapp = "failed";
      }
    }

    return NextResponse.json({ data: order, whatsapp });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
