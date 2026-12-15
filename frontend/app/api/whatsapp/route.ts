import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { sendWhatsAppDueAlert, fetchDueBreakdown } from "@/lib/whatsapp";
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

      // Customers who owe the shop AND have a phone on file
      const allDue = await prisma.customer.findMany({ where: { totalDue: { gt: 0 } } });
      const dueCustomers = allDue.filter((c): c is typeof c & { phone: string } => !!c.phone);

      const results = await Promise.allSettled(
        dueCustomers.map(async c =>
          sendWhatsAppDueAlert(c.phone, c.name, c.totalDue, await fetchDueBreakdown(c.id))
        )
      );

      const sent = results.filter(r => r.status === "fulfilled" && r.value.success).length;
      const failed = results.length - sent;
      const skipped = allDue.length - dueCustomers.length;

      return NextResponse.json({ sent, failed, total: results.length, skipped });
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
