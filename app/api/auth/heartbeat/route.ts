import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE } from "@/lib/auth/session-cookie";

/**
 * Keeps the caller's ActiveSession fresh. Returns { alive: false } when the token is
 * missing or no longer maps to a session (e.g. an admin force-logged-out this device),
 * which the dashboard uses to force a logout.
 */
export async function POST() {
  try {
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (!token) return NextResponse.json({ alive: false });

    const result = await prisma.activeSession.updateMany({
      where: { sessionToken: token },
      data: { lastSeenAt: new Date() },
    });

    return NextResponse.json({ alive: result.count > 0 });
  } catch (error) {
    console.error("heartbeat error:", error);
    // Don't kick the user out on a transient server error.
    return NextResponse.json({ alive: true });
  }
}
