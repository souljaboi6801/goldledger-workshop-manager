/**
 * A demo visitor has a pass from the Python API instead of a Supabase login. The cookie only
 * tells the screens about it: the API checks the pass on every request.
 */
export const DEMO_COOKIE = "demo_session";
export const GITHUB_URL = "https://github.com/souljaboi6801/gold-due-python";

// Longer than the pass itself, so that an ended visit gets an explanation on the login page.
const COOKIE_SECONDS = 24 * 3600;

export function readDemoToken(): string | null {
  if (typeof document === "undefined") return null;
  return document.cookie.match(new RegExp(`(?:^|; )${DEMO_COOKIE}=([^;]+)`))?.[1] ?? null;
}

function writeCookie(value: string, seconds: number) {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${DEMO_COOKIE}=${value}; Path=/; Max-Age=${seconds}; SameSite=Lax${secure}`;
}

export const saveDemoToken = (token: string) => writeCookie(token, COOKIE_SECONDS);
export const endDemo = () => writeCookie("", 0);
