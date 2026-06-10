import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { fetchLiveGoldRates, karatsFrom24K } from "@/lib/gold-scraper";

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const live = await fetchLiveGoldRates();

    if (live.success && live.rates) {
      return NextResponse.json({
        success: true,
        rates: live.rates,
        source: "metals.live + exchangerate-api.com",
        goldUSDPerOz: live.goldUSDPerOz,
        usdToInr: live.usdToInr,
        note: "Approximate Indian retail price including duties",
      });
    }

    // Fallback: pre-fill from the last saved 24K rate so inputs still populate.
    const last24 = await prisma.goldRate.findFirst({
      where: { karat: "24K" },
      orderBy: { updatedAt: "desc" },
    });
    if (last24) {
      return NextResponse.json({
        success: true,
        rates: karatsFrom24K(last24.ratePerGram),
        source: "last saved rate (live source unavailable)",
        note: "Live source unavailable — showing your last saved rate. Verify before applying.",
      });
    }

    return NextResponse.json({ success: false, error: live.error ?? "Could not fetch rates", rates: null });
  } catch (error) {
    console.error("Live rate route error:", error);
    return NextResponse.json({ success: false, error: String(error), rates: null }, { status: 500 });
  }
}
