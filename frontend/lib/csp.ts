const origin = (url: string | undefined) => (url ? new URL(url).origin : "");

/**
 * Tells the browser what this site may load. Only scripts with the nonce of this page view run,
 * so text that somebody saves in the app can never run as code.
 */
export function contentSecurityPolicy(nonce: string): string {
  // React needs eval for its error messages, only while developing.
  const dev = process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : "";
  const servers = [process.env.NEXT_PUBLIC_API_URL, process.env.NEXT_PUBLIC_SUPABASE_URL].map(origin);
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev}`,
    // Charts, pop-ups and the print layout set their sizes with inline styles.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self'",
    ["connect-src 'self'", ...servers].filter(Boolean).join(" "),
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}
