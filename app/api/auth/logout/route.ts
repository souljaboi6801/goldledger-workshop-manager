import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE, clearSessionCookieOptions } from "@/lib/auth/session-cookie";

/**
 * Clears the caller's ActiveSession record and the session cookie. Never blocks logout:
 * a missing/unknown token still returns success so the client can complete Supabase sign-out.
 */
export async function POST() {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  try {
    if (token) {
      await prisma.activeSession.deleteMany({ where: { sessionToken: token } });
    }
  } catch (error) {
    console.error("logout error (ignored):", error);
  }
  const res = NextResponse.json({ success: true });
  res.cookies.set(SESSION_COOKIE, "", clearSessionCookieOptions());
  return res;
}
