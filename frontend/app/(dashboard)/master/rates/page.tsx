"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Check, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { KARATS, RateChart, type Karat, type RatePoint } from "@/components/rate-chart";
import { Cell, Field, ListState, Notice, PanelHeading, RowsTable, fieldClass } from "@/components/screen-parts";
import { Button } from "@/components/ui/button";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, readError } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { GoldRate } from "@/types";

type ScrapeResponse = {
  success: boolean;
  rates?: Record<string, number>;
  error?: string;
  source?: string;
  note?: string;
};

function timeSince(date: Date) {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes > 1 ? "s" : ""} ago`;
  const h = Math.floor(minutes / 60);
  return `${h} hour${h > 1 ? "s" : ""} ago`;
}

export default function RatesPage() {
  const qc = useQueryClient();
  // Manual overrides for the pre-filled live inputs (per karat).
  const [edited, setEdited] = useState<Partial<Record<Karat, number>>>({});

  const { data: rates, isLoading } = useQuery({
    queryKey: ["rates"],
    queryFn: async () => {
      const res = await apiFetch("/rates");
      return (await res.json()).data as GoldRate[];
    },
  });

  const { data: history = [] } = useQuery({
    queryKey: ["gold-rate-history"],
    queryFn: async () => {
      const res = await apiFetch("/gold-rate/history");
      return ((await res.json()).data ?? []) as RatePoint[];
    },
  });

  // Live rates — useQuery auto-fetches on mount; refetch on demand.
  const { data: scrape, isFetching: fetching, refetch: fetchLiveRates, dataUpdatedAt } = useQuery({
    queryKey: ["gold-rate-scrape"],
    queryFn: async () => {
      const res = await apiFetch("/gold-rate/scrape");
      return (await res.json()) as ScrapeResponse;
    },
    refetchOnWindowFocus: false,
    staleTime: 60 * 60 * 1000,
  });

  const liveRates = scrape?.success ? scrape.rates ?? null : null;
  const fetchError = scrape && !scrape.success
    ? (scrape.error ?? "Could not fetch rates. Check internet connection.")
    : null;
  const lastFetched = liveRates && dataUpdatedAt ? new Date(dataUpdatedAt) : null;

  // Value shown in each editable input: the admin's override, else the fetched value.
  const valueFor = (k: Karat) => edited[k] ?? liveRates?.[k] ?? 0;

  const applyMutation = useMutation({
    mutationFn: async () => {
      const payload = Object.fromEntries(KARATS.map((k) => [k, valueFor(k)]).filter(([, v]) => (v as number) > 0));
      if (Object.keys(payload).length === 0) throw new Error("Enter at least one rate");
      const res = await apiFetch("/rates/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rates: payload, source: "auto-live" }),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rates"] });
      qc.invalidateQueries({ queryKey: ["gold-rates"] });        // dashboard rate card
      qc.invalidateQueries({ queryKey: ["gold-rate-history"] });
      toast.success("Rates updated and saved to shop");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const latestByKarat = (k: string) =>
    (rates ?? [])
      .filter((r) => r.karat === k)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];

  const hasHistory = history.length >= 2;

  return (
    <div>
      <h1 className="mb-5 text-[32px] font-semibold leading-tight">Gold Rates</h1>

      <section aria-label="Shop rates" className="mb-10">
        <PanelHeading title="Shop rates, ₹ per gram" />
        {isLoading ? <Skeleton className="h-16 w-full max-w-3xl" /> : (
          <dl className="grid max-w-3xl grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-4">
            {["24K", "22K", "18K", "14K"].map((karat) => {
              const latest = latestByKarat(karat);
              return (
                <div key={karat}>
                  <dt className="text-[15px] font-medium text-muted-foreground">{karat}</dt>
                  <dd className="text-[30px] font-semibold leading-tight tabular-nums">{latest ? formatCurrency(latest.ratePerGram) : "—"}</dd>
                </div>
              );
            })}
          </dl>
        )}
      </section>

      <div className="mb-10 grid gap-x-10 gap-y-10 xl:grid-cols-2">
        <section aria-label="Live rates" className="min-w-0">
          <PanelHeading title="Live Chennai gold rates">
            <Button variant="outline" onClick={() => { setEdited({}); fetchLiveRates(); }} disabled={fetching}>
              {fetching ? <Loader2 className="animate-spin" /> : <RefreshCw />} {fetching ? "Fetching…" : "Fetch Live Rates"}
            </Button>
          </PanelHeading>
          <p className="mb-4 text-[15px] text-muted-foreground">
            Source: {scrape?.source ?? "international price + Indian duties"}
            {lastFetched && `. Last fetched: ${timeSince(lastFetched)}`}
          </p>
          {fetchError && <Notice tone="error" className="mb-4">{fetchError}</Notice>}

          <div className="grid gap-4 sm:grid-cols-3">
            {KARATS.map((k) => (
              <div key={k}>
                <p className="text-[15px] font-medium">{k} Gold</p>
                {fetching && !liveRates ? <Skeleton className="my-1 h-8 w-28" /> : (
                  <p className="mb-2 text-2xl font-semibold tabular-nums">{liveRates?.[k] != null ? `₹${liveRates[k].toLocaleString("en-IN")}` : "—"}</p>
                )}
                <Field label={`New ${k} rate (₹/g)`}>
                  <DecimalInput className={fieldClass} placeholder="0" value={valueFor(k)} onChange={(n) => setEdited((p) => ({ ...p, [k]: n }))} />
                </Field>
              </div>
            ))}
          </div>

          <Notice className="my-4">
            These are estimated rates, calculated from international gold prices + Indian import duties (~20%). Actual
            retail rates may vary by ₹100-500/g. Always verify with your local GJF or IBJA bulletin, and adjust if
            needed, before updating.
          </Notice>
          <Button onClick={() => applyMutation.mutate()} disabled={applyMutation.isPending} className="w-full sm:w-auto">
            {applyMutation.isPending ? <Loader2 className="animate-spin" /> : <Check />} Apply to Shop Rates
          </Button>
        </section>

        <section aria-label="Gold rate trend" className="min-w-0">
          <PanelHeading title="Gold rate trend (last 30 days)" />
          {hasHistory ? <RateChart data={history} /> : (
            <ListState loading={false} empty title="No trend yet" hint="Rate history will appear here as you update rates">{null}</ListState>
          )}
        </section>
      </div>

      <section aria-label="Saved rates" className="max-w-3xl">
        <PanelHeading title="Saved rates" count={isLoading ? undefined : rates?.length} />
        <ListState loading={isLoading} empty={!rates?.length} title="No rates saved yet" hint="Use Apply to Shop Rates to save the first ones">
          <RowsTable cardsBelow={0}>
            <thead><tr><th>Karat</th><th className="num">Rate / Gram</th><th className="after-num">Updated At</th></tr></thead>
            <tbody>
              {rates?.map((r) => (
                <tr key={r.id}>
                  <Cell className="font-semibold">{r.karat}</Cell>
                  <Cell num className="font-medium">{formatCurrency(r.ratePerGram)}</Cell>
                  <Cell className="after-num whitespace-nowrap tabular-nums">{formatDate(r.updatedAt)}</Cell>
                </tr>
              ))}
            </tbody>
          </RowsTable>
        </ListState>
      </section>
    </div>
  );
}
