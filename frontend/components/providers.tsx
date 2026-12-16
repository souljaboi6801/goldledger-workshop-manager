"use client";

import { MutationCache, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ThemeProvider } from "next-themes";
import { Toaster } from "sonner";
import { useState } from "react";

export function Providers({ children, nonce }: { children: React.ReactNode; nonce?: string }) {
  const [queryClient] = useState(() => {
    const client: QueryClient = new QueryClient({
      // One payment changes the Due tab, the bill, the reports and the dashboard. Data is
      // kept for a minute, so after any save all of it must be loaded again. Not the gold
      // rate lookup: that asks an outside service.
      mutationCache: new MutationCache({
        onSuccess: () => {
          void client.invalidateQueries({ predicate: (q) => q.queryKey[0] !== "gold-rate-scrape" });
        },
      }),
      defaultOptions: {
        queries: {
          staleTime: 60 * 1000,
          retry: 1,
        },
      },
    });
    return client;
  });

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider attribute="class" defaultTheme="light" enableSystem disableTransitionOnChange nonce={nonce}>
        {children}
        <Toaster richColors position="top-right" />
      </ThemeProvider>
    </QueryClientProvider>
  );
}
