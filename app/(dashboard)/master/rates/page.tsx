"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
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
import { formatCurrency, formatDate } from "@/lib/utils";
import type { GoldRate } from "@/types";

const KARATS = ["24K", "22K", "18K"] as const;
type Karat = (typeof KARATS)[number];

interface LiveRates {
  rates: Record<string, number>;
  lastUpdated: string;
  source: "live" | "cached";
  usdPerGram: number | null;
  usdInr: number | null;
}
type HistoryPoint = { date: string; "24K"?: number; "22K"?: number; "18K"?: number };

function timeAgo(iso: string) {
  const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} minute${m > 1 ? "s" : ""} ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} hour${h > 1 ? "s" : ""} ago`;
  return `${Math.floor(h / 24)} day(s) ago`;
}

export default function RatesPage() {
  const qc = useQueryClient();
  const [manual, setManual] = useState<Record<Karat, number>>({ "24K": 0, "22K": 0, "18K": 0 });

  const { data: rates, isLoading } = useQuery({
    queryKey: ["rates"],
    queryFn: async () => {
      const res = await fetch("/api/rates");
      return (await res.json()).data as GoldRate[];
    },
  });

  const { data: live, isFetching: liveFetching, refetch: refetchLive } = useQuery({
    queryKey: ["gold-rate-live"],
    queryFn: async () => {
      const res = await fetch("/api/gold-rate/live");
      if (!res.ok) throw new Error("Failed to load live rates");
      return (await res.json()) as LiveRates;
    },
    refetchInterval: 30 * 60 * 1000, // 30 minutes
  });

  const { data: history = [] } = useQuery({
    queryKey: ["gold-rate-history"],
    queryFn: async () => {
      const res = await fetch("/api/gold-rate/history");
      return ((await res.json()).data ?? []) as HistoryPoint[];
    },
  });

  // Auto-refresh live rates every 30 min (also covered by refetchInterval).
  useEffect(() => {
    const id = setInterval(() => refetchLive(), 30 * 60 * 1000);
    return () => clearInterval(id);
  }, [refetchLive]);

  const saveMutation = useMutation({
    mutationFn: async (payload: { rates: Record<string, number>; source: string }) => {
      const res = await fetch("/api/rates/bulk", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to save");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["rates"] });
      qc.invalidateQueries({ queryKey: ["gold-rates"] });        // dashboard rate card
      qc.invalidateQueries({ queryKey: ["gold-rate-history"] });
      toast.success("Rates updated just now");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const latestByKarat = (k: string) =>
    (rates ?? [])
      .filter((r) => r.karat === k)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];

  const applyLive = () => {
    if (!live) return;
    saveMutation.mutate({ rates: live.rates, source: "live" });
  };

  const submitManual = () => {
    const payload = Object.fromEntries(KARATS.filter((k) => manual[k] > 0).map((k) => [k, manual[k]]));
    if (Object.keys(payload).length === 0) {
      toast.error("Enter at least one rate");
      return;
    }
    saveMutation.mutate({ rates: payload, source: "manual" });
    setManual({ "24K": 0, "22K": 0, "18K": 0 });
  };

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
          <TrendingUp className="h-6 w-6 text-[#2d6a9f]" /> Gold Rates
        </h2>
        <p className="text-muted-foreground text-sm mt-1">Live market rates, trends and manual updates</p>
      </div>

      {/* ── LIVE MARKET RATES ── */}
      <div style={{ background: "#f0f7ff", border: "1px solid #bfdbfe", borderRadius: "10px", padding: "20px 24px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "10px", marginBottom: "14px" }}>
          <span style={{ fontSize: "12px", fontWeight: 700, letterSpacing: "0.08em", color: "#1e40af" }}>
            LIVE MARKET RATES{live ? ` · ${live.source === "live" ? "Live" : "Cached"}` : ""}
          </span>
          <div style={{ display: "flex", gap: "8px", alignItems: "center" }}>
            {live && <span style={{ fontSize: "12px", color: "#64748b" }}>Last updated: {timeAgo(live.lastUpdated)}</span>}
            <button onClick={() => refetchLive()} disabled={liveFetching}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", height: "32px", padding: "0 12px", borderRadius: "6px", border: "1px solid #bfdbfe", background: "white", color: "#2563aa", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>
              {liveFetching ? <Loader2 size={14} className="animate-spin" /> : <RefreshCw size={14} />} Refresh
            </button>
            <button onClick={applyLive} disabled={!live || saveMutation.isPending}
              style={{ display: "inline-flex", alignItems: "center", gap: "6px", height: "32px", padding: "0 12px", borderRadius: "6px", border: "none", background: "#1e3a5f", color: "white", fontSize: "12px", fontWeight: 600, cursor: "pointer" }}>
              {saveMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} Apply to Shop Rates
            </button>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {KARATS.map((k) => (
            <div key={k} style={{ background: "white", border: "1px solid #bfdbfe", borderRadius: "8px", padding: "14px 16px" }}>
              <p style={{ fontSize: "12px", fontWeight: 600, color: "#64748b", margin: 0 }}>{k}</p>
              <p style={{ fontSize: "22px", fontWeight: 700, color: "#1e3a5f", margin: "4px 0 0 0" }}>
                {live ? `₹${live.rates[k]?.toLocaleString("en-IN") ?? "—"}` : "…"}
              </p>
              <p style={{ fontSize: "11px", color: "#94a3b8", margin: 0 }}>per gram</p>
            </div>
          ))}
        </div>
      </div>

      {/* ── MANUAL UPDATE ── */}
      <Card>
        <CardHeader className="pb-3"><CardTitle className="text-base">Manual Rate Update</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
            {KARATS.map((k) => (
              <div key={k}>
                <label className="text-sm text-muted-foreground mb-1 block">{k} rate (₹/g)</label>
                <DecimalInput className={inputClassName} placeholder="0"
                  value={manual[k]} onChange={(n) => setManual((p) => ({ ...p, [k]: n }))} />
              </div>
            ))}
            <button onClick={submitManual} disabled={saveMutation.isPending}
              style={{ height: "40px", borderRadius: "6px", border: "none", background: "#1e3a5f", color: "white", fontSize: "14px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center", gap: "6px" }}>
              {saveMutation.isPending && <Loader2 size={15} className="animate-spin" />} Update Rates
            </button>
          </div>
        </CardContent>
      </Card>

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
                <p className="text-xl font-bold text-[#2d6a9f]">{latest ? formatCurrency(latest.ratePerGram) : "—"}</p>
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
