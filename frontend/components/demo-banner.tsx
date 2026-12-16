import { ExternalLink } from "lucide-react";
import { GITHUB_URL } from "@/lib/demo";

/** On every page of the demo. Never printed. */
export function DemoBanner() {
  return (
    <div className="no-print flex shrink-0 flex-wrap items-center justify-between gap-x-6 bg-gold-soft px-4 py-1.5 text-[15px] sm:px-6 lg:px-10">
      <p><strong className="font-semibold">Demo mode:</strong> data resets every night.</p>
      <a
        href={GITHUB_URL} target="_blank" rel="noreferrer"
        className="inline-flex min-h-7 items-center gap-1.5 rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        View the code on GitHub <ExternalLink className="h-4 w-4" aria-hidden />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </div>
  );
}
