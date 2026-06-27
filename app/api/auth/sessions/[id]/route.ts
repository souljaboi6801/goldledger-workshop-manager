import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { createServerSupabaseClient } from "@/lib/supabase/server";

/**
 * Admin force-logout: delete an ActiveSession by id. The affected device's next
 * heartbeat returns { alive: false } and it is redirected to login.
 */
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const supabase = await createServerSupabaseClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { id } = await params;
    const sessionId = parseInt(id, 10);
    if (Number.isNaN(sessionId)) return NextResponse.json({ error: "Invalid session id" }, { status: 400 });

    await prisma.activeSession.deleteMany({ where: { id: sessionId } });
    return NextResponse.json({ success: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
