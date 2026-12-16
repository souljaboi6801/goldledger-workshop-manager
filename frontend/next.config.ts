import type { NextConfig } from "next";

// The Content-Security-Policy is different for every page view, so proxy.ts sets that one.
const SECURITY_HEADERS = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  headers: () => [{ source: "/:path*", headers: SECURITY_HEADERS }],
};

export default nextConfig;
