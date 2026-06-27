import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";

const schema = z.object({
  email: z.string().email(),
  otp: z.string().min(1),
});

const MAX_ATTEMPTS = 3;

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

    // OTP is correct — consume it (single-use) and grant login.
    await prisma.loginOtp.update({ where: { id: record.id }, data: { used: true } });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Email and code are required" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Verification failed";
    console.error("verify-otp error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
