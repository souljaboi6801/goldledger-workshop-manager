import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ exists: false });

    const { searchParams } = new URL(req.url);
    const billNo = searchParams.get("billNo")?.trim();
    if (!billNo) return NextResponse.json({ exists: false });
    const excludeId = searchParams.get("excludeId");

    const existing = await prisma.order.findFirst({
      where: { billNo, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: { billNo: true, customer: { select: { name: true } } },
    });

    return NextResponse.json({
      exists: !!existing,
      customerName: existing?.customer?.name ?? null,
    });
  } catch (error) {
    console.error("check-bill error:", error);
    return NextResponse.json({ exists: false });
  }
}
