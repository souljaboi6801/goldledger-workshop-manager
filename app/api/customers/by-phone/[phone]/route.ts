import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export async function GET(_req: NextRequest, { params }: { params: Promise<{ phone: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { phone } = await params;
    const customer = await prisma.customer.findFirst({ where: { phone: phone.trim() } });
    // Return null (200) when not found so the client can offer to create one.
    return NextResponse.json(customer ?? null);
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}
