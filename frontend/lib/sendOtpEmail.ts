import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

// Resend requires a verified domain for the `from` address. Until the client has
// a custom domain, Resend's shared sandbox sender (onboarding@resend.dev) works.
// Override with RESEND_FROM once a domain is verified.
const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";
const FROM = process.env.RESEND_FROM ?? `${SHOP_NAME} <onboarding@resend.dev>`;

/**
 * Send the 6-digit login OTP to the fixed admin inbox (ADMIN_2FA_EMAIL).
 * `loginEmail` is the address that attempted the login — shown in the body so the
 * admin knows whose login they are approving. Throws on send failure so the caller
 * (request-otp route) can surface the error to the user.
 */
export async function sendOtpEmail(loginEmail: string, otp: string) {
  const to = process.env.ADMIN_2FA_EMAIL;
  if (!to) throw new Error("ADMIN_2FA_EMAIL is not configured");
  if (!process.env.RESEND_API_KEY) throw new Error("RESEND_API_KEY is not configured");

  const { error } = await resend.emails.send({
    from: FROM,
    to,
    subject: `Login Verification Code — ${otp}`,
    html: `
      <h2>${SHOP_NAME} — Login Alert</h2>
      <p>Someone is trying to log in with: <strong>${loginEmail}</strong></p>
      <p>Verification code:</p>
      <h1 style="font-size:48px;letter-spacing:8px;color:#2d6a9f">
        ${otp}
      </h1>
      <p>This code expires in <strong>10 minutes</strong>.</p>
      <p>If you do not recognise this login attempt,
      ignore this email — they will not get in.</p>
      <p>${SHOP_NAME} Admin Panel</p>
    `,
  });

  if (error) {
    throw new Error(error.message ?? "Failed to send verification email");
  }
}
