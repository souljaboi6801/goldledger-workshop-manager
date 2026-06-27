"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Pings /api/auth/heartbeat every 5 minutes to keep the single-active-session row fresh.
 * If the server reports the session is no longer alive (e.g. an admin force-logged-out
 * this device), the user is signed out and sent to the login screen.
 */
export function SessionHeartbeat() {
  const router = useRouter();

  useEffect(() => {
    const ping = async () => {
      try {
        const res = await fetch("/api/auth/heartbeat", { method: "POST" });
        const data = await res.json();
        if (!data.alive) {
          router.push("/login?reason=session_ended");
        }
      } catch {
        // network blip — ignore, retry next interval
      }
    };
    const interval = setInterval(ping, 5 * 60 * 1000); // every 5 minutes
    return () => clearInterval(interval);
  }, [router]);

  return null;
}
