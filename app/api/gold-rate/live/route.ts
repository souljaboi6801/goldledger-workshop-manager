import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function karatRates(base24: number) {
  return {
    "24K": Math.round(base24),
    "22K": Math.round(base24 * (22 / 24)),
    "18K": Math.round(base24 * (18 / 24)),
  };
}

export async function GET() {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const key = process.env.GOLD_API_KEY;

    // Try the live source if a key is configured.
    if (key) {
      try {
        const ctrl = new AbortController();
        const timeout = setTimeout(() => ctrl.abort(), 5000);
        const res = await fetch("https://www.goldapi.io/api/XAU/INR", {
          headers: { "x-access-token": key, "Content-Type": "application/json" },
          signal: ctrl.signal,
          cache: "no-store",
        });
        clearTimeout(timeout);
        if (res.ok) {
          const d = await res.json();
          const base24 = d.price_gram_24k ?? (d.price ? d.price / 31.1035 : 0);
          if (base24 > 0) {
            return NextResponse.json({
              rates: {
                "24K": Math.round(d.price_gram_24k ?? base24),
                "22K": Math.round(d.price_gram_22k ?? base24 * (22 / 24)),
                "18K": Math.round(d.price_gram_18k ?? base24 * (18 / 24)),
              },
              lastUpdated: new Date().toISOString(),
              source: "live",
              usdPerGram: d.price_gram_24k_usd ?? null,
              usdInr: d.chart_data?.usd_inr ?? null,
            });
          }
        }
      } catch {
        // fall through to cached fallback
      }
    }

    // Fallback: derive from the most recent saved 24K rate (or a sensible default).
    const last24 = await prisma.goldRate.findFirst({
      where: { karat: "24K" },
      orderBy: { updatedAt: "desc" },
    });
    const base24 = last24?.ratePerGram ?? 7200;

    return NextResponse.json({
      rates: karatRates(base24),
      lastUpdated: (last24?.updatedAt ?? new Date()).toISOString(),
      source: "cached",
      usdPerGram: null,
      usdInr: null,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
