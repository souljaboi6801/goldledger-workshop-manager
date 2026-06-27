/** Name of the httpOnly cookie holding the single-active-session token. */
export const SESSION_COOKIE = "app-session-token";

const EIGHT_HOURS = 60 * 60 * 8;

type CookieOptions = {
  httpOnly: boolean;
  secure: boolean;
  sameSite: "lax" | "strict" | "none";
  path: string;
  maxAge: number;
};

/** Cookie options for the session token (httpOnly, secure in prod). */
export function sessionCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: EIGHT_HOURS,
  };
}

/** Options to clear the session cookie. */
export function clearSessionCookieOptions(): CookieOptions {
  return { ...sessionCookieOptions(), maxAge: 0 };
}
