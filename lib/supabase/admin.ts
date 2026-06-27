import { createClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client for privileged server-side lookups (never expose to
 * the browser). Used to resolve a Supabase auth user id by email during 2FA, before
 * the user's own session exists.
 */
export function createAdminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } }
  );
}

/** Best-effort: resolve the Supabase user id for an email. Returns null if unavailable. */
export async function getUserIdByEmail(email: string): Promise<string | null> {
  try {
    if (!process.env.SUPABASE_SERVICE_ROLE_KEY) return null;
    const admin = createAdminClient();
    // Small single-admin user base — listing and matching is fine.
    const { data, error } = await admin.auth.admin.listUsers();
    if (error) return null;
    const target = email.toLowerCase().trim();
    const match = data.users.find((u) => (u.email ?? "").toLowerCase() === target);
    return match?.id ?? null;
  } catch {
    return null;
  }
}
