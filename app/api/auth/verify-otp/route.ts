import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { prisma } from "@/lib/prisma";
import { getUserIdByEmail } from "@/lib/supabase/admin";
import { SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session-cookie";

const schema = z.object({
  email: z.string().email(),
  otp: z.string().min(1),
});

const MAX_ATTEMPTS = 3;
const STALE_MS = 2 * 60 * 60 * 1000; // 2 hours — sessions idle longer are abandoned

export async function POST(req: NextRequest) {
  try {
    const { email, otp } = schema.parse(await req.json());
    const normalizedEmail = email.toLowerCase().trim();

    // Most recent live code for this email.
    const record = await prisma.loginOtp.findFirst({
      where: { email: normalizedEmail, used: false, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
    });

    if (!record) {
      return NextResponse.json({ error: "Invalid or expired code" }, { status: 400 });
    }

    if (record.otp !== otp.trim()) {
      const attempts = record.attempts + 1;
      const lockedOut = attempts >= MAX_ATTEMPTS;
      // On the 3rd wrong try, burn the code so it can't be used again (server-enforced lockout).
      await prisma.loginOtp.update({
        where: { id: record.id },
        data: { attempts, used: lockedOut },
      });
      if (lockedOut) {
        return NextResponse.json(
          { error: "Too many attempts. Please log in again.", lockout: true, attemptsRemaining: 0 },
          { status: 400 }
        );
      }
      return NextResponse.json(
        { error: "Incorrect code", attemptsRemaining: MAX_ATTEMPTS - attempts },
        { status: 400 }
      );
    }

    // OTP is correct. Enforce single active session BEFORE consuming the OTP, so a
    // blocked user can retry the same code once the other device logs out.
    const existing = await prisma.activeSession.findUnique({ where: { email: normalizedEmail } });
    if (existing) {
      if (existing.lastSeenAt > new Date(Date.now() - STALE_MS)) {
        return NextResponse.json(
          {
            error: "already_logged_in",
            message: "This account is already active on another device. Ask the current user to log out first.",
          },
          { status: 409 }
        );
      }
      // Stale (idle > 2h) — treat as abandoned and clear it.
      await prisma.activeSession.delete({ where: { email: normalizedEmail } });
    }

    // Register the new session and consume the OTP.
    const sessionToken = crypto.randomUUID();
    const userId = (await getUserIdByEmail(normalizedEmail)) ?? normalizedEmail;
    const deviceInfo = req.headers.get("user-agent") || null;

    await prisma.$transaction([
      prisma.activeSession.upsert({
        where: { email: normalizedEmail },
        create: { userId, email: normalizedEmail, sessionToken, deviceInfo },
        update: { sessionToken, userId, loggedInAt: new Date(), lastSeenAt: new Date(), deviceInfo },
      }),
      prisma.loginOtp.update({ where: { id: record.id }, data: { used: true } }),
    ]);

    // Hand the client an httpOnly session token cookie (alongside the Supabase session).
    const res = NextResponse.json({ success: true, sessionToken });
    res.cookies.set(SESSION_COOKIE, sessionToken, sessionCookieOptions());
    return res;
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Email and code are required" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Verification failed";
    console.error("verify-otp error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
