import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const bulkSchema = z.object({
  rates: z.record(z.string(), z.number().positive()),
  source: z.string().default("manual"),
});

export async function POST(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const body = await req.json();
    const { rates, source } = bulkSchema.parse(body);

    const entries = Object.entries(rates).filter(([, v]) => v > 0);
    if (entries.length === 0) {
      return NextResponse.json({ error: "No valid rates provided" }, { status: 400 });
    }

    await prisma.$transaction([
      ...entries.map(([karat, ratePerGram]) =>
        prisma.goldRate.create({ data: { karat, ratePerGram } })
      ),
      ...entries.map(([karat, rate]) =>
        prisma.goldRateHistory.create({ data: { karat, rate, source } })
      ),
    ]);

    return NextResponse.json({ success: true, count: entries.length }, { status: 201 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: error.issues }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
