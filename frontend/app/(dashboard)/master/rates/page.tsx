"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { TrendingUp, Loader2, RefreshCw, Check } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { DataTable } from "@/components/data-table";
import { inputClassName } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from "recharts";
import { apiFetch, readError } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/utils";
import type { GoldRate } from "@/types";

const KARATS = ["24K", "22K", "18K"] as const;
type Karat = (typeof KARATS)[number];

type HistoryPoint = { date: string; "24K"?: number; "22K"?: number; "18K"?: number };
type ScrapeResponse = {
  success: boolean;
  rates?: Record<string, number>;
  error?: string;
  source?: string;
  note?: string;
};

const TOP_BORDER: Record<Karat, string> = { "24K": "var(--c-primary)", "22K": "#c8960c", "18K": "#64748b" };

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
      return ((await res.json()).data ?? []) as HistoryPoint[];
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

  const columns: ColumnDef<GoldRate>[] = [
    { accessorKey: "karat", header: "Karat" },
    { accessorKey: "ratePerGram", header: "Rate / Gram", cell: ({ row }) => formatCurrency(row.original.ratePerGram) },
    { accessorKey: "updatedAt", header: "Updated At", cell: ({ row }) => formatDate(row.original.updatedAt) },
  ];

  const hasHistory = history.length >= 2;

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <TrendingUp className="h-6 w-6 text-[var(--c-primary)]" /> Gold Rates
        </h2>
        <p className="text-muted-foreground text-sm mt-1">Estimated live rates, trends and manual updates</p>
      </div>

      {/* ── LIVE RATES (international price + duties) ── */}
      <div style={{
        background: "white", borderRadius: "10px", padding: "20px 24px",
        border: fetchError ? "1px solid #fecaca" : "1px solid #e2e8f0",
      }}>
        <div style={{ marginBottom: "14px" }}>
          <p style={{ fontSize: "12px", fontWeight: 700, letterSpacing: "0.08em", color: "#1e3a5f", margin: 0 }}>
            LIVE CHENNAI GOLD RATES
          </p>
          <p style={{ fontSize: "12px", color: "#94a3b8", margin: "2px 0 0 0" }}>
            Source: {scrape?.source ?? "international price + Indian duties"}
          </p>
        </div>

        {/* Display boxes */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {KARATS.map((k) => (
            <div key={k} style={{
              background: "white", border: "1px solid #e2e8f0",
              borderTop: `3px solid ${TOP_BORDER[k]}`, borderRadius: "8px", padding: "16px 20px",
            }}>
              <p style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, margin: 0 }}>{k} Gold</p>
              {fetching && !liveRates ? (
                <div className="shimmer-bar" style={{ height: "28px", borderRadius: "4px", margin: "6px 0" }} />
              ) : (
                <p style={{ fontSize: "24px", fontWeight: 800, color: "#0f172a", margin: "4px 0 0 0" }}>
                  {liveRates ? `₹${liveRates[k]?.toLocaleString("en-IN") ?? "—"}` : "—"}
                </p>
              )}
              <p style={{ fontSize: "11px", color: "#94a3b8", margin: 0 }}>per gram</p>
            </div>
          ))}
        </div>

        {/* Editable pre-filled inputs */}
        <p style={{ fontSize: "12px", color: "#64748b", margin: "16px 0 8px 0" }}>
          These are estimated rates. Verify with your local GJF bulletin and adjust if needed.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {KARATS.map((k) => (
            <div key={k}>
              <label style={{ fontSize: "12px", color: "#64748b", fontWeight: 600, display: "block", marginBottom: "4px" }}>
                {k} (₹/g)
              </label>
              <DecimalInput className={inputClassName} placeholder="0"
                value={valueFor(k)} onChange={(n) => setEdited((p) => ({ ...p, [k]: n }))} />
            </div>
          ))}
        </div>

        {/* Info note */}
        <div style={{
          background: "#fffbeb", border: "1px solid #fde68a", borderRadius: "6px",
          padding: "12px 16px", fontSize: "12px", color: "#92400e", marginTop: "14px",
        }}>
          ℹ️ These rates are calculated from international gold prices + Indian import duties (~20%).
          Actual retail rates may vary by ₹100-500/g. Always verify with your local GJF or IBJA bulletin
          before updating.
        </div>

        {/* Actions */}
        <div style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap", marginTop: "14px" }}>
          <span style={{ fontSize: "12px", color: fetchError ? "#dc2626" : "#94a3b8" }}>
            {fetchError ? fetchError : lastFetched ? `Last fetched: ${timeSince(lastFetched)}` : "Fetching…"}
          </span>
          <div style={{ display: "flex", gap: "8px", marginLeft: "auto" }}>
            <button onClick={() => { setEdited({}); fetchLiveRates(); }} disabled={fetching}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", height: "34px", padding: "0 14px", borderRadius: "6px", border: "1px solid var(--c-primary)", background: "white", color: "var(--c-primary)", fontSize: "13px", fontWeight: 600, cursor: fetching ? "not-allowed" : "pointer" }}>
              {fetching ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />}
              {fetching ? "Fetching…" : "Fetch Live Rates"}
            </button>
            <button onClick={() => applyMutation.mutate()} disabled={applyMutation.isPending}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", height: "34px", padding: "0 14px", borderRadius: "6px", border: "none", background: "var(--c-primary)", color: "white", fontSize: "13px", fontWeight: 600, cursor: applyMutation.isPending ? "not-allowed" : "pointer" }}>
              {applyMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
              Apply to Shop Rates
            </button>
          </div>
        </div>
      </div>

      {/* ── TREND GRAPH ── */}
      <div style={{ background: "white", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "20px" }}>
        <h3 style={{ color: "#0f172a", fontSize: "15px", fontWeight: 600, margin: 0 }}>Gold Rate Trend (Last 30 Days)</h3>
        <p style={{ color: "#94a3b8", fontSize: "12px", margin: "2px 0 16px 0" }}>₹ per gram · Tamil Nadu market</p>
        {hasHistory ? (
          <ResponsiveContainer width="100%" height={280}>
            <LineChart data={history} margin={{ top: 4, right: 8, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
              <XAxis dataKey="date" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={{ stroke: "#e2e8f0" }} tickLine={false} />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false}
                tickFormatter={(v) => `₹${Number(v).toLocaleString("en-IN")}`} />
              <Tooltip formatter={(value, name) => [`₹${Number(value).toLocaleString("en-IN")}`, name]} contentStyle={{ fontSize: "12px", borderRadius: "8px", border: "1px solid #e2e8f0" }} />
              <Legend wrapperStyle={{ fontSize: "12px", color: "#64748b" }} iconType="circle" />
              <Line type="monotone" dataKey="24K" stroke="#1e3a5f" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="22K" stroke="#c8960c" strokeWidth={2} dot={false} />
              <Line type="monotone" dataKey="18K" stroke="#60a5fa" strokeWidth={2} dot={false} />
            </LineChart>
          </ResponsiveContainer>
        ) : (
          <div style={{ height: "200px", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: "13px" }}>
            Rate history will appear here as you update rates
          </div>
        )}
      </div>

      {/* ── CURRENT SHOP RATES ── */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {["24K", "22K", "18K", "14K"].map((karat) => {
          const latest = latestByKarat(karat);
          return (
            <Card key={karat}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">{karat}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xl font-bold text-[var(--c-primary)]">{latest ? formatCurrency(latest.ratePerGram) : "—"}</p>
                <p className="text-xs text-muted-foreground">per gram</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <DataTable columns={columns} data={rates ?? []} isLoading={isLoading} />
    </div>
  );
}
