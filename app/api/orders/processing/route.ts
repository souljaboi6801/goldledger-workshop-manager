import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(req: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // ?confirmed=true  → processing orders confirmed in the Processing tab (Completed queue)
    // ?confirmed=false → processing orders awaiting confirmation (Processing tab)
    // (no param)       → all processing orders
    const confirmedParam = req.nextUrl.searchParams.get("confirmed");
    const where: { status: string; processingConfirmed?: boolean } = { status: "processing" };
    if (confirmedParam === "true") where.processingConfirmed = true;
    else if (confirmedParam === "false") where.processingConfirmed = false;

    const orders = await prisma.order.findMany({
      where,
      include: { customer: true, model: true, employee: true },
      orderBy: { tokenNo: "asc" },
    });

    return NextResponse.json({ data: orders });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
