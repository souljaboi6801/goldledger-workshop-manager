import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sendWhatsAppDueAlert } from "@/lib/whatsapp";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { prisma } from "@/lib/prisma";

const alertSchema = z.object({
  phone: z.string().min(10),
  name: z.string().min(1),
  amount: z.number().positive(),
});

const bulkAlertSchema = z.object({
  bulk: z.literal(true),
});

async function requireAuth() {
  const supabase = await createServerSupabaseClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new Error("Unauthorized");
}

export async function POST(req: NextRequest) {
  try {
    await requireAuth();
    const body = await req.json();

    if (body.bulk) {
      bulkAlertSchema.parse(body);

      const dueOrders = await prisma.order.findMany({
        where: { dueAmount: { gt: 0 } },
        include: { customer: true },
      });

      const customerDues = new Map<string, { name: string; phone: string; amount: number }>();
      for (const order of dueOrders) {
        const existing = customerDues.get(order.customerId);
        if (existing) {
          existing.amount += order.dueAmount;
        } else {
          customerDues.set(order.customerId, {
            name: order.customer.name,
            phone: order.customer.phone,
            amount: order.dueAmount,
          });
        }
      }

      const results = await Promise.allSettled(
        Array.from(customerDues.values()).map(({ name, phone, amount }) =>
          sendWhatsAppDueAlert(phone, name, amount)
        )
      );

      const sent = results.filter((r) => r.status === "fulfilled" && r.value.success).length;
      const failed = results.length - sent;

      return NextResponse.json({ sent, failed, total: results.length });
    }

    const data = alertSchema.parse(body);
    const result = await sendWhatsAppDueAlert(data.phone, data.name, data.amount);

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: message === "Unauthorized" ? 401 : 500 });
  }
}
