import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { sendOtpEmail } from "@/lib/sendOtpEmail";

const schema = z.object({ email: z.string().email() });

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes

export async function POST(req: NextRequest) {
  try {
    const { email } = schema.parse(await req.json());
    const normalizedEmail = email.toLowerCase().trim();

    // Housekeeping: drop expired / used codes so the table never grows unbounded.
    await prisma.loginOtp.deleteMany({
      where: { OR: [{ expiresAt: { lt: new Date() } }, { used: true }] },
    });

    // Only one live code per email at a time — remove any previous unused ones.
    await prisma.loginOtp.deleteMany({ where: { email: normalizedEmail, used: false } });

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    await prisma.loginOtp.create({
      data: {
        email: normalizedEmail,
        otp,
        expiresAt: new Date(Date.now() + OTP_TTL_MS),
        used: false,
      },
    });

    // Send AFTER persisting so a code always exists; surface send failures to the client.
    await sendOtpEmail(normalizedEmail, otp);

    // Never return the OTP in the response.
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "A valid email is required" }, { status: 400 });
    }
    const message = error instanceof Error ? error.message : "Failed to send verification code";
    console.error("request-otp error:", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
