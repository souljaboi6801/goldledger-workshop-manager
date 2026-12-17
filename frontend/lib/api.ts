import { endDemo, readDemoToken } from "@/lib/demo";
import { createClient } from "@/lib/supabase/client";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "";

/**
 * fetch() for the Python API: adds the base URL and the Supabase access token.
 *
 * `accessToken` is only for the login page, whose session is not saved yet. Everywhere
 * else a 401 (token not valid) or 403 (2FA not done) sends the user back to login.
 * A demo visitor sends the demo pass instead.
 */
export async function apiFetch(
  path: string,
  init: RequestInit = {},
  accessToken?: string
): Promise<Response> {
  const supabase = createClient();
  const demo = accessToken ? null : readDemoToken();
  const token = accessToken ?? demo ?? (await supabase.auth.getSession()).data.session?.access_token;

  const headers = new Headers(init.headers);
  if (token) headers.set("Authorization", `Bearer ${token}`);
  // A file upload sets its own Content-Type, with the boundary.
  if (init.body && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(`${API_URL}${path}`, { ...init, headers });

  if (demo && res.status === 401) {
    endDemo();
    window.location.assign("/login?demo=ended");
    return res;
  }
  if (!accessToken && (res.status === 401 || res.status === 403)) {
    await supabase.auth.signOut({ scope: "local" });
    window.location.assign("/login");
  }
  return res;
}

/** The error text of a failed response. Validation errors come as a list of issues. */
export async function readError(res: Response): Promise<string> {
  const error: unknown = (await res.json().catch(() => null))?.error;
  if (typeof error === "string") return error;
  if (Array.isArray(error)) {
    return error
      .map((issue: { path?: unknown[]; message?: string }) =>
        [issue.path?.join("."), issue.message].filter(Boolean).join(": ")
      )
      .join(", ");
  }
  return "Something went wrong. Please try again.";
}
