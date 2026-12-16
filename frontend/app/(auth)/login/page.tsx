"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useRouter } from "next/navigation";
import { Gem, Loader2, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { createClient as createSupabaseClient, type Session } from "@supabase/supabase-js";
import { apiFetch } from "@/lib/api";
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

/**
 * Supabase client for the password step. It keeps the session in memory only, so nothing
 * is saved in the browser until 2FA passes: a reload lands back on the login form.
 */
const createPendingClient = () =>
  createSupabaseClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        storageKey: "login-pending",
      },
    }
  );

type PendingLogin = { client: ReturnType<typeof createPendingClient>; session: Session };

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const form = useForm<LoginValues>({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: "", password: "" },
  });

  // Two-factor step state. The session from the password step is held in memory ONLY;
  // it is saved in the browser after the API has verified the code.
  const [step, setStep] = useState<"credentials" | "otp">("credentials");
  const [pending, setPending] = useState<PendingLogin | null>(null);
  const [otp, setOtp] = useState("");
  const [otpError, setOtpError] = useState("");
  const [verifying, setVerifying] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => (c <= 1 ? 0 : c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  /* STEP 1 — verify password, then have the API email a code. */
  const onSubmit = async (values: LoginValues) => {
    setIsLoading(true);
    const client = createPendingClient();
    try {
      const { data, error } = await client.auth.signInWithPassword(values);
      if (error) {
        toast.error(error.message);
        return;
      }

      const res = await apiFetch("/auth/request-otp", { method: "POST" }, data.session.access_token);
      const json = await res.json();
      if (!res.ok) {
        void client.auth.signOut({ scope: "local" });
        toast.error(json.error ?? "Could not send verification code");
        return;
      }

      setPending({ client, session: data.session });
      setOtp("");
      setOtpError("");
      setCooldown(RESEND_COOLDOWN);
      setStep("otp");
      toast.success("Verification code sent to the admin email");
    } catch {
      void client.auth.signOut({ scope: "local" });
      toast.error("Could not reach the server. Please try again.");
    } finally {
      setIsLoading(false);
    }
  };

  const backToLogin = (message?: string) => {
    // End the unfinished session on Supabase too.
    void pending?.client.auth.signOut({ scope: "local" });
    setPending(null);
    setStep("credentials");
    setOtp("");
    setOtpError("");
    form.setValue("password", "");
    if (message) toast.error(message);
  };

  /* STEP 2 — verify the code, then save the session in the browser. */
  const handleVerify = async () => {
    if (!pending) { backToLogin("Session expired. Please log in again."); return; }
    if (otp.trim().length !== 6) { setOtpError("Enter the 6-digit code"); return; }
    setVerifying(true);
    setOtpError("");
    try {
      const { access_token, refresh_token } = pending.session;
      const res = await apiFetch(
        "/auth/verify-otp",
        { method: "POST", body: JSON.stringify({ otp: otp.trim() }) },
        access_token
      );
      const json = await res.json();

      if (!res.ok) {
        if (json.lockout) { backToLogin("Too many attempts. Please log in again."); return; }
        if (res.status === 401) { backToLogin("Session expired. Please log in again."); return; }
        const remaining = json.attemptsRemaining;
        setOtpError(
          typeof remaining === "number"
            ? `Incorrect code — ${remaining} attempt${remaining === 1 ? "" : "s"} remaining`
            : typeof json.error === "string" ? json.error : "Incorrect code"
        );
        setOtp("");
        return;
      }

      // Code accepted: this same session now works on the API, so keep it.
      const { error } = await createClient().auth.setSession({ access_token, refresh_token });
      if (error) { backToLogin(error.message); return; }

      setPending(null);
      toast.success("Logged in successfully!");
      router.push("/");
      router.refresh();
    } catch {
      setOtpError("Could not reach the server. Please try again.");
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0 || !pending) return;
    setOtpError("");
    setOtp("");
    try {
      const res = await apiFetch(
        "/auth/request-otp",
        { method: "POST" },
        pending.session.access_token
      );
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
