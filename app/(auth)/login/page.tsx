"use client";

export const dynamic = "force-dynamic";

import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { Gem, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

const loginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(6, "Password must be at least 6 characters"),
});

type LoginValues = z.infer<typeof loginSchema>;

const RESEND_COOLDOWN = 60; // seconds

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  // Two-factor step state. Credentials are held in memory ONLY between step 1 and 2,
  // and are re-used to establish the real Supabase session after the OTP is verified.
  const [step, setStep] = useState<"credentials" | "otp" | "blocked">("credentials");
  const creds = useRef<LoginValues | null>(null);
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  // Set when redirected back after being force/auto-logged-out on another device.
  const [sessionEnded, setSessionEnded] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("reason") === "session_ended") {
      setSessionEnded(true);
    }
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => (c <= 1 ? 0 : c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  /* STEP 1 — verify password, then send OTP (no session granted yet). */
  const onSubmit = async (values: LoginValues) => {
    setIsLoading(true);
    const supabase = createClient();
    try {
      // Validate the password first…
      const { error } = await supabase.auth.signInWithPassword({
        email: values.email,
        password: values.password,
      });
      if (error) {
        toast.error(error.message);
        return;
      }
      // …then immediately drop the session: access is not granted until 2FA passes.
      await supabase.auth.signOut();

      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: values.email }),
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json.error ?? "Could not send verification code");
        return;
      }

      creds.current = values;
      setOtp("");
      setOtpError("");
      setCooldown(RESEND_COOLDOWN);
      setStep("otp");
      toast.success("Verification code sent to the admin email");
    } finally {
      setIsLoading(false);
    }
  };

  const backToLogin = (message?: string) => {
    creds.current = null;
    setStep("credentials");
    setOtp("");
    setOtpError("");
    form.setValue("password", "");
    if (message) toast.error(message);
  };

  /* STEP 2 — verify OTP, then establish the real session. */
  const handleVerify = async () => {
    if (!creds.current) { backToLogin("Session expired. Please log in again."); return; }
    if (otp.trim().length !== 6) { setOtpError("Enter the 6-digit code"); return; }
    setVerifying(true);
    setOtpError("");
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: creds.current.email, otp: otp.trim() }),
      });
      const json = await res.json();

      if (!res.ok) {
        // Single active session: this account is already logged in elsewhere.
        if (res.status === 409 || json.error === "already_logged_in") {
          setStep("blocked");
          return;
        }
        if (json.lockout) { backToLogin("Too many attempts. Please log in again."); return; }
        const remaining = json.attemptsRemaining;
        setOtpError(
          typeof remaining === "number"
            ? `Incorrect code — ${remaining} attempt${remaining === 1 ? "" : "s"} remaining`
            : json.error ?? "Incorrect code"
        );
        setOtp("");
        return;
      }

      // OTP good — now actually sign in.
      const supabase = createClient();
      const { error } = await supabase.auth.signInWithPassword({
        email: creds.current.email,
        password: creds.current.password,
      });
      if (error) { backToLogin(error.message); return; }

      creds.current = null;
      toast.success("Logged in successfully!");
      router.push("/");
      router.refresh();
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || !creds.current) return;
    setOtpError("");
    setOtp("");
    try {
      const res = await fetch("/api/auth/request-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: creds.current.email }),
      });
      const json = await res.json();
      if (!res.ok) { toast.error(json.error ?? "Could not resend code"); return; }
      setCooldown(RESEND_COOLDOWN);
      toast.success("A new code has been sent");
    } catch {
      toast.error("Could not resend code");
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-[#e8f4fd] to-[#f0f7ff] dark:from-zinc-900 dark:to-zinc-800 p-4">
      <Card className="w-full max-w-md shadow-xl">
        {step === "credentials" ? (
          <>
            <CardHeader className="text-center">
              <div className="flex justify-center mb-4">
                <div className="h-14 w-14 rounded-2xl bg-[#2d6a9f] flex items-center justify-center">
                  <Gem className="h-7 w-7 text-white" />
                </div>
              </div>
              <CardTitle className="text-2xl font-bold">
                {process.env.NEXT_PUBLIC_SHOP_NAME ?? "Gold Admin"}
              </CardTitle>
              <CardDescription>Sign in to access the admin panel</CardDescription>
            </CardHeader>
            <CardContent>
              {sessionEnded && (
                <div style={{
                  background: "#eff6ff", borderLeft: "4px solid #2563aa", color: "#1e40af",
                  padding: "10px 14px", borderRadius: "6px", fontSize: "13px", marginBottom: "16px", lineHeight: 1.5,
                }}>
                  You were logged out because this account was opened on another device.
                </div>
              )}
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input placeholder="admin@example.com" type="email" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="password"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Password</FormLabel>
                        <FormControl>
                          <Input placeholder="••••••••" type="password" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button
                    type="submit"
                    className="w-full bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white"
                    disabled={isLoading}
                  >
                    {isLoading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                    Sign In
                  </Button>
                </form>
              </Form>
            </CardContent>
          </>
        ) : step === "blocked" ? (
          <CardContent className="pt-6">
            <div style={{
              background: "#fffbeb", borderLeft: "4px solid #f59e0b", color: "#92400e",
              padding: "16px 18px", borderRadius: "6px", fontSize: "14px", lineHeight: 1.6,
            }}>
              <p style={{ fontWeight: 700, margin: "0 0 8px 0", fontSize: "15px" }}>⚠ Account Already Active</p>
              <p style={{ margin: 0 }}>
                This account is currently logged in on another device.
                Only one person can use this account at a time.
                Ask the current user to log out, then try again.
              </p>
            </div>
            <Button
              type="button"
              onClick={() => backToLogin()}
              className="w-full mt-4 bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white"
            >
              Back to Login
            </Button>
          </CardContent>
        ) : (
          <>
            <CardHeader className="text-center">
              <div className="flex justify-center mb-4">
                <div className="h-14 w-14 rounded-2xl bg-[#2d6a9f] flex items-center justify-center">
                  <ShieldCheck className="h-7 w-7 text-white" />
                </div>
              </div>
              <CardTitle className="text-2xl font-bold">Verification Required</CardTitle>
              <CardDescription>
                A 6-digit code has been sent to the admin email. Enter it below to continue.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form
                onSubmit={(e) => { e.preventDefault(); handleVerify(); }}
                className="space-y-4"
              >
                <input
                  autoFocus
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={otp}
                  onChange={(e) => { setOtp(e.target.value.replace(/\D/g, "").slice(0, 6)); setOtpError(""); }}
                  placeholder="------"
                  style={{
                    width: "100%", height: "56px", textAlign: "center",
                    fontSize: "32px", fontWeight: 700, letterSpacing: "12px",
                    borderRadius: "8px", border: `1px solid ${otpError ? "#dc2626" : "#e2e8f0"}`,
                    color: "#0f172a", outline: "none", fontFamily: "ui-monospace, monospace",
                  }}
                />
                {otpError && (
                  <p style={{ color: "#dc2626", fontSize: "13px", textAlign: "center", margin: 0 }}>
                    {otpError}
                  </p>
                )}
                <Button
                  type="submit"
                  className="w-full bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white"
                  disabled={verifying || otp.length !== 6}
                >
                  {verifying && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Verify
                </Button>
                <div className="flex items-center justify-between text-sm">
                  <button
                    type="button"
                    onClick={() => backToLogin()}
                    className="text-muted-foreground hover:underline"
                  >
                    ← Back to login
                  </button>
                  <button
                    type="button"
                    onClick={handleResend}
                    disabled={cooldown > 0}
                    className="text-[#2d6a9f] hover:underline disabled:text-muted-foreground disabled:no-underline disabled:cursor-not-allowed"
                  >
                    {cooldown > 0 ? `Resend code (${cooldown}s)` : "Resend code"}
                  </button>
                </div>
              </form>
            </CardContent>
          </>
        )}
      </Card>
    </div>
  );
}
