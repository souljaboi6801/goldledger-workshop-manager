import { NextResponse } from "next/server";
import { format } from "date-fns";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

type Point = { date: string; "24K"?: number; "22K"?: number; "18K"?: number };

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const since = new Date();
    since.setDate(since.getDate() - 30);

    const rows = await prisma.goldRateHistory.findMany({
      where: { recordedAt: { gte: since } },
      orderBy: { recordedAt: "asc" },
    });

    // Group by day; latest value per karat per day wins (rows are ascending).
    const byDay = new Map<string, Point>();
    for (const r of rows) {
      const key = r.recordedAt.toISOString().slice(0, 10);
      const entry = byDay.get(key) ?? { date: format(r.recordedAt, "dd MMM") };
      if (r.karat === "24K") entry["24K"] = r.rate;
      else if (r.karat === "22K") entry["22K"] = r.rate;
      else if (r.karat === "18K") entry["18K"] = r.rate;
      byDay.set(key, entry);
    }

    return NextResponse.json({ data: Array.from(byDay.values()) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
