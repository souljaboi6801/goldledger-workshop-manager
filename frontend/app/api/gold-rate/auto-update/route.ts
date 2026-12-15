import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { fetchLiveGoldRates } from "@/lib/gold-scraper";

export async function POST() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const result = await fetchLiveGoldRates();
    if (!result.success || !result.rates) {
      return NextResponse.json(
        { success: false, error: "Live rate fetch failed: " + result.error },
        { status: 500 }
      );
    }

    const rates = result.rates;
    const karats = ["24K", "22K", "18K"] as const;

    // GoldRate has no unique karat column — the app keeps rate history as
    // appended rows and reads the latest per karat, so we append (not upsert).
    await prisma.$transaction([
      ...karats.map((k) => prisma.goldRate.create({ data: { karat: k, ratePerGram: rates[k] } })),
      ...karats.map((k) =>
        prisma.goldRateHistory.create({ data: { karat: k, rate: rates[k], source: "auto-live" } })
      ),
    ]);

    return NextResponse.json({
      success: true,
      rates,
      message: "Rates updated successfully",
      source: "metals.live + exchangerate-api.com",
    });
  } catch (error) {
    console.error("Auto-update error:", error);
    return NextResponse.json({ success: false, error: String(error) }, { status: 500 });
  }
}
