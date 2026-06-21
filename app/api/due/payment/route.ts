import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendDueUpdateMessage } from "@/lib/send-due-update";

const paymentSchema = z.object({
  customerId: z.string().min(1),
  amountPaid: z.number().positive(),
  notes: z.string().optional(),
  // BUG 1: every payment must be tied to a specific order — no more general payments.
  relatedOrderId: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    // BUG 1: explicit guard so the client gets a clean message (not a Zod array).
    if (!body?.relatedOrderId) {
      return NextResponse.json({ error: "relatedOrderId is required" }, { status: 400 });
    }
    const { customerId, amountPaid, notes, relatedOrderId } = paymentSchema.parse(body);

    const customer = await prisma.customer.findUnique({ where: { id: customerId } });
    if (!customer) return NextResponse.json({ error: "Customer not found" }, { status: 404 });

    const previousDue = customer.totalDue;
    // Allow negative balances: a negative due means the shop owes the customer.
    const balanceDue = previousDue - amountPaid;

    const [payment, updatedCustomer] = await prisma.$transaction([
      prisma.duePayment.create({
        data: { customerId, previousDue, amountPaid, balanceDue, notes, relatedOrderId: relatedOrderId || null },
      }),
      prisma.customer.update({
        where: { id: customerId },
        data: { totalDue: balanceDue },
      }),
    ]);

    // Auto WhatsApp confirmation (non-blocking — payment already saved above).
    const { whatsapp, customerName } = await sendDueUpdateMessage({
      customerId, amountPaid, balanceDue, relatedOrderId,
    });

    return NextResponse.json(
      { data: payment, newTotalDue: updatedCustomer.totalDue, whatsapp, customerName },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { searchParams } = new URL(req.url);
    const customerId = searchParams.get("customerId");

    const payments = await prisma.duePayment.findMany({
      where: customerId ? { customerId } : {},
      include: { customer: true },
      orderBy: { paidAt: "desc" },
    });

    return NextResponse.json({ data: payments });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
