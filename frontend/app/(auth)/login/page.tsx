"use client";

export const dynamic = "force-dynamic";

import { Suspense, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { createClient as createSupabaseClient, type Session } from "@supabase/supabase-js";
import { apiFetch, readError } from "@/lib/api";
import { endDemo, saveDemoToken } from "@/lib/demo";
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
import { LoginShowcase } from "@/components/login-showcase";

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

function DemoIntro() {
  return (
    <p className="mt-2 text-muted-foreground">
      Take an order from receiving to delivery, record a due and print the bill.
    </p>
  );
}

/** Says why a visitor is back here after their demo visit ran out. */
function DemoNote() {
  if (useSearchParams().get("demo") !== "ended") return <DemoIntro />;
  return (
    <p role="status" className="mt-3 rounded-md bg-gold-soft px-4 py-2.5 text-[15px] font-medium">
      Your demo visit has ended. You can start a new one.
    </p>
  );
}

export default function LoginPage() {
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();
  const [startingDemo, setStartingDemo] = useState(false);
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

  /* The public demo: one click, no account. */
  const startDemo = async () => {
    setStartingDemo(true);
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL ?? ""}/auth/demo`, { method: "POST" });
      if (!res.ok) throw new Error(await readError(res));
      saveDemoToken(((await res.json()) as { token: string }).token);
      router.push("/");
      router.refresh();
    } catch (e) {
      // A TypeError is fetch() without an answer.
      toast.error(e instanceof Error && !(e instanceof TypeError) ? e.message : "Could not reach the server. Please try again.");
      setStartingDemo(false);
    }
  };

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
      endDemo();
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
    <div className="grid min-h-screen lg:grid-cols-[19fr_17fr]">
      <LoginShowcase />

      <main className="flex flex-col">
        <p className="bg-brand px-6 py-4 text-xl font-semibold text-white lg:hidden">GoldLedger</p>

        <div className="mx-auto flex w-full max-w-[488px] flex-1 flex-col justify-center px-6 py-12">
          {step === "credentials" ? (
            <>
              <h1 className="text-[34px] font-semibold leading-tight">See it with a sample shop</h1>
              <Suspense fallback={<DemoIntro />}><DemoNote /></Suspense>
              <Button type="button" onClick={startDemo} disabled={startingDemo} className="mt-6 h-14 w-full text-lg">
                {startingDemo && <Loader2 className="animate-spin" />}
                {startingDemo ? "Opening the demo…" : "Try the live demo"}
              </Button>
              <p className="mt-3 text-center font-medium">No sign-up needed</p>
              <p className="text-center text-[15px] text-muted-foreground">Portfolio demo · fictional shop and data</p>
              <p className="mt-1 text-center">
                <Link
                  href="/about"
                  className="inline-flex min-h-11 items-center rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  About this project
                </Link>
              </p>

              <div className="mb-7 mt-4 flex items-center gap-4 text-[15px] text-muted-foreground">
                <span className="h-px flex-1 bg-border" /> or <span className="h-px flex-1 bg-border" />
              </div>

              <h2 className="text-lg font-semibold">Admin login</h2>
              <p className="text-[15px] text-muted-foreground">Email and password, then a 6-digit code by email.</p>
              <Form {...form}>
                <form onSubmit={form.handleSubmit(onSubmit)} className="mt-4 space-y-4">
                  <FormField
                    control={form.control}
                    name="email"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Email</FormLabel>
                        <FormControl>
                          <Input className="h-11" placeholder="admin@example.com" type="email" autoComplete="username" {...field} />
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
                          <Input className="h-11" placeholder="••••••••" type="password" autoComplete="current-password" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button type="submit" variant="outline" className="h-11 w-full text-base" disabled={isLoading || startingDemo}>
                    {isLoading && <Loader2 className="animate-spin" />}
                    Email me a login code
                  </Button>
                </form>
              </Form>
            </>
          ) : (
            <>
              <h1 className="text-[34px] font-semibold leading-tight">Enter your code</h1>
              <p id="otp-help" className="mt-2 text-muted-foreground">
                We sent a 6-digit code to the admin email.
              </p>
              <form
                onSubmit={(e) => { e.preventDefault(); handleVerify(); }}
                className="mt-8 space-y-5"
              >
                <div>
                  <Input
                    autoFocus
                    aria-label="6-digit code"
                    aria-describedby={otpError ? "otp-error" : "otp-help"}
                    aria-invalid={!!otpError}
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => { setOtp(e.target.value.replace(/\D/g, "").slice(0, 6)); setOtpError(""); }}
                    className="h-16 text-center text-[32px] font-semibold tracking-[12px] sm:text-[32px] aria-invalid:border-destructive"
                  />
                  {otpError && (
                    <p id="otp-error" role="alert" className="mt-2 text-sm font-medium text-destructive">
                      {otpError}
                    </p>
                  )}
                </div>
                <Button type="submit" className="h-12 w-full text-base" disabled={verifying || otp.length !== 6}>
                  {verifying && <Loader2 className="animate-spin" />}
                  Verify
                </Button>
                <div className="flex items-center justify-between">
                  <Button type="button" variant="link" className="px-0" onClick={() => backToLogin()}>
                    Back to login
                  </Button>
                  <Button type="button" variant="link" className="px-0" onClick={handleResend} disabled={cooldown > 0}>
                    {cooldown > 0 ? `Resend code (${cooldown}s)` : "Resend code"}
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
