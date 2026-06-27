"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Users, ShoppingBag, AlertCircle, TrendingUp, MessageSquare, Loader2, RefreshCw, Monitor, LogOut,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
} from "recharts";
import { toast } from "sonner";
import { format } from "date-fns";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";

interface NewOrder {
  id: string; tokenNo: number; recDate: string; weight: number;
  finalWeight: number; orderBalance: number; status: string;
  customer: { name: string; city: string | null; };
  model: { name: string } | null;
}

interface Customer { id: string; name: string; totalDue: number; }

interface ActiveSession {
  id: number; email: string; loggedInAt: string; lastSeenAt: string; deviceInfo: string | null;
}

const STATUS_COLORS: Record<string, string> = {
  receiving: "info", pending: "warning", processing: "secondary",
  completed: "success", delivered: "outline", rework: "destructive",
};

function StatCard({
  title, value, icon: Icon, isLoading, subtitle, valueColor = "#0f172a", valueSize = "28px", action,
}: {
  title: string; value: string | number; icon: React.ComponentType<{ className?: string }>;
  isLoading?: boolean; subtitle?: string; valueColor?: string; valueSize?: string; action?: React.ReactNode;
}) {
  return (
    <div style={{
      background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "10px",
      padding: "20px 24px", boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
    }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ color: "#64748b", fontSize: "13px", fontWeight: 500 }}>{title}</span>
        <Icon className="h-[18px] w-[18px] text-[#2d6a9f] opacity-70" />
      </div>
      {isLoading ? (
        <Skeleton className="h-7 w-24 mt-2" />
      ) : (
        <>
          <div style={{ color: valueColor, fontSize: valueSize, fontWeight: 700, marginTop: "8px" }}>{value}</div>
          {subtitle && <p style={{ color: "#94a3b8", fontSize: "12px", marginTop: "4px" }}>{subtitle}</p>}
          {action}
        </>
      )}
    </div>
  );
}

export default function DashboardPage() {
  const qc = useQueryClient();
  const [sendingAll, setSendingAll] = useState(false);
  const [updatingRate, setUpdatingRate] = useState(false);
  // FIX 4: bulk WhatsApp preview
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMsg, setPreviewMsg] = useState("");
  const [previewCount, setPreviewCount] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);

  const refreshRateFromMarket = async () => {
    setUpdatingRate(true);
    try {
      const res = await fetch("/api/gold-rate/auto-update", { method: "POST" });
      const data = await res.json();
      if (res.ok && data.success) {
        await qc.invalidateQueries({ queryKey: ["gold-rates"] });
        toast.success("Rate updated from market");
      } else {
        toast.error(data.error ?? "Failed to update rate");
      }
    } catch {
      toast.error("Failed to update rate");
    } finally {
      setUpdatingRate(false);
    }
  };

  const { data: ordersData, isLoading: ordersLoading } = useQuery({
    queryKey: ["orders-recent"],
    queryFn: async () => {
      const res = await fetch("/api/orders");
      const json = await res.json();
      return (json.data as NewOrder[]).slice(0, 10);
    },
  });

  const { data: customersData, isLoading: customersLoading } = useQuery({
    queryKey: ["customers-count"],
    queryFn: async () => {
      const res = await fetch("/api/customers?pageSize=1");
      return (await res.json()).total as number;
    },
  });

  const { data: allCustomers } = useQuery({
    queryKey: ["customers-all"],
    queryFn: async () => {
      const res = await fetch("/api/customers?pageSize=500");
      return (await res.json()).data as Customer[];
    },
  });

  // FIX 6: split dues into "customers owe shop" (positive) and "shop owes customers" (negative)
  const oweList = (allCustomers ?? []).filter(c => c.totalDue > 0);
  const shopList = (allCustomers ?? []).filter(c => c.totalDue < 0);
  const oweTotal = oweList.reduce((s, c) => s + c.totalDue, 0);
  const shopTotal = shopList.reduce((s, c) => s + Math.abs(c.totalDue), 0);
  const dueCustomersCount = oweList.length;

  const { data: pendingCount } = useQuery({
    queryKey: ["orders-pending-count"],
    queryFn: async () => {
      const res = await fetch("/api/orders?status=pending");
      return ((await res.json()).data as NewOrder[]).length;
    },
  });

  const { data: ratesData } = useQuery({
    queryKey: ["gold-rates"],
    queryFn: async () => {
      const res = await fetch("/api/rates");
      return (await res.json()).data as { karat: string; ratePerGram: number; updatedAt: string }[];
    },
  });

  const { data: dueTrend } = useQuery({
    queryKey: ["dashboard-due-trend"],
    queryFn: async () => {
      const res = await fetch(`/api/dashboard/due-trend?year=${new Date().getFullYear()}`);
      return (await res.json()) as {
        data: { month: string; customersOwe: number; shopOwes: number }[];
        totalCustomersOwe: number;
        totalShopOwes: number;
      };
    },
  });

  // Active sessions (single-active-session admin override)
  const { data: activeSessions = [] } = useQuery({
    queryKey: ["active-sessions"],
    queryFn: async () => {
      const res = await fetch("/api/auth/sessions");
      if (!res.ok) return [] as ActiveSession[];
      return ((await res.json()).data ?? []) as ActiveSession[];
    },
    refetchInterval: 30000,
  });
  const [forcingId, setForcingId] = useState<number | null>(null);
  const forceLogout = async (id: number) => {
    setForcingId(id);
    try {
      const res = await fetch(`/api/auth/sessions/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
      await qc.invalidateQueries({ queryKey: ["active-sessions"] });
      toast.success("Session force-logged out");
    } catch {
      toast.error("Could not force logout");
    } finally {
      setForcingId(null);
    }
  };

  const latestRate22K = ratesData
    ?.filter(r => r.karat === "22K")
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];

  // FIX 4: build a preview (sample message + recipient count) before sending in bulk
  const openBulkPreview = async () => {
    setPreviewMsg("");
    setPreviewCount(0);
    setPreviewLoading(true);
    setPreviewOpen(true);
    try {
      const res = await fetch("/api/whatsapp/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bulk: true, preview: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to build preview");
      setPreviewMsg(json.preview ?? "");
      setPreviewCount(json.count ?? 0);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build preview");
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleSendAllAlerts = async () => {
    setSendingAll(true);
    try {
      const res = await fetch("/api/whatsapp/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bulk: true }),
      });
      const json = await res.json();
      if (res.ok) {
        setPreviewOpen(false);
        toast.success(`Sent ${json.sent} alerts (${json.failed} failed)`);
      } else {
        toast.error(json.error ?? "Failed");
      }
    } catch {
      toast.error("Failed to send alerts");
    } finally {
      setSendingAll(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 style={{ color: "#0f172a", fontSize: "24px", fontWeight: 700, marginBottom: "4px" }}>Dashboard</h2>
        <p style={{ color: "#64748b", fontSize: "14px", fontWeight: 400, margin: 0 }}>Overview of your jewellery shop</p>
      </div>

      {(oweList.length > 0 || shopList.length > 0) && (
        <div style={{
          background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "10px",
          padding: "14px 20px", display: "flex", alignItems: "center",
          justifyContent: "space-between", gap: "12px", flexWrap: "wrap",
        }}>
          <div style={{ display: "flex", alignItems: "center", gap: "8px", flexWrap: "wrap" }}>
            {oweList.length > 0 && (
              <span style={{
                display: "inline-flex", alignItems: "center", gap: "6px",
                background: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca",
                borderRadius: "6px", padding: "6px 12px", fontSize: "13px", fontWeight: 600,
              }}>
                ↑ {oweList.length} customer{oweList.length > 1 ? "s" : ""} owe shop · {oweTotal.toFixed(3)}g
              </span>
            )}
            {shopList.length > 0 && (
              <span style={{
                display: "inline-flex", alignItems: "center", gap: "6px",
                background: "#eff6ff", color: "#2563aa", border: "1px solid #bfdbfe",
                borderRadius: "6px", padding: "6px 12px", fontSize: "13px", fontWeight: 600,
              }}>
                ↓ {shopList.length} customer{shopList.length > 1 ? "s" : ""} shop owes · {shopTotal.toFixed(3)}g
              </span>
            )}
          </div>
          {oweList.length > 0 && (
            <button onClick={openBulkPreview} disabled={sendingAll || previewLoading}
              style={{
                display: "inline-flex", alignItems: "center", gap: "8px",
                background: "#ffffff", color: "#2d6a9f", border: "1px solid #2d6a9f",
                borderRadius: "6px", padding: "7px 16px", fontSize: "13px", fontWeight: 600,
                cursor: sendingAll || previewLoading ? "not-allowed" : "pointer",
              }}>
              {sendingAll || previewLoading ? <Loader2 size={15} className="animate-spin" /> : <MessageSquare size={15} />}
              Send WhatsApp Alerts
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard title="Total Customers" value={customersData ?? 0} icon={Users} isLoading={customersLoading} />
        <StatCard title="Today's Rate (22K)"
          value={latestRate22K ? `₹${Math.round(latestRate22K.ratePerGram).toLocaleString("en-IN")}` : "Tap to set rate"}
          subtitle={latestRate22K ? "per gram · Updated today" : "Set in Master → Gold Rates"}
          icon={TrendingUp}
          valueColor={latestRate22K ? "#0f172a" : "#94a3b8"} valueSize={latestRate22K ? "28px" : "18px"}
          action={
            <button onClick={refreshRateFromMarket} disabled={updatingRate}
              style={{ marginTop: "6px", fontSize: "11px", color: "#2d6a9f", background: "none", border: "none", padding: 0, cursor: updatingRate ? "not-allowed" : "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}>
              {updatingRate ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
              {updatingRate ? "Updating…" : "Refresh from market"}
            </button>
          } />
        <StatCard title="Due Customers" value={dueCustomersCount} icon={AlertCircle} subtitle="With pending balance"
          valueColor={dueCustomersCount > 0 ? "#dc2626" : "#0f172a"} />
        <StatCard title="Pending Orders" value={pendingCount ?? 0} icon={ShoppingBag} subtitle="Awaiting assignment"
          valueColor={(pendingCount ?? 0) > 0 ? "#d97706" : "#0f172a"} />
      </div>

      <div style={{
        background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "10px",
        padding: "24px", boxShadow: "0 1px 3px rgba(0,0,0,0.04)",
      }}>
        <h3 style={{ color: "#0f172a", fontSize: "15px", fontWeight: 600, margin: "0 0 2px 0" }}>
          Monthly Due Breakdown ({new Date().getFullYear()})
        </h3>
        <p style={{ color: "#94a3b8", fontSize: "12px", margin: "0 0 18px 0" }}>
          Outstanding amounts by direction, per month
        </p>
        {dueTrend ? (
          <>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={dueTrend.data} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="month" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={{ stroke: "#e2e8f0" }} tickLine={false} />
                <YAxis
                  tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false}
                  tickFormatter={(v) => `${Number(v).toLocaleString(undefined, { maximumFractionDigits: 3 })}g`}
                />
                <Tooltip
                  formatter={(value, name) => [`${Number(value).toFixed(3)}g`, name]}
                  contentStyle={{ fontSize: "12px", borderRadius: "8px", border: "1px solid #e2e8f0" }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", color: "#64748b" }} iconType="circle" />
                <Bar dataKey="customersOwe" name="Customers Owe Shop" fill="#dc2626" radius={[4, 4, 0, 0]} />
                <Bar dataKey="shopOwes" name="Shop Owes Customers" fill="#2563aa" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <p style={{ color: "#475569", fontSize: "13px", marginTop: "12px", textAlign: "center" }}>
              Currently: <strong style={{ color: "#dc2626" }}>{(dueTrend.totalCustomersOwe ?? 0).toFixed(3)}g</strong> owed to shop,{" "}
              <strong style={{ color: "#2563aa" }}>{(dueTrend.totalShopOwes ?? 0).toFixed(3)}g</strong> owed to customers
            </p>
          </>
        ) : (
          <Skeleton className="h-[280px] w-full" />
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Orders</CardTitle>
        </CardHeader>
        <CardContent>
          {ordersLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Token</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Area</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead>Weight</TableHead>
                    <TableHead>Balance</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {!ordersData?.length ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground h-20">
                        No orders yet
                      </TableCell>
                    </TableRow>
                  ) : (
                    ordersData.map((order) => (
                      <TableRow key={order.id}>
                        <TableCell className="font-bold text-[#B8860B]">{order.tokenNo}</TableCell>
                        <TableCell className="font-medium">{order.customer.name}</TableCell>
                        <TableCell className="text-muted-foreground">{order.customer.city ?? "—"}</TableCell>
                        <TableCell>{order.model?.name ?? "—"}</TableCell>
                        <TableCell>{order.weight.toFixed(3)}g</TableCell>
                        <TableCell>
                          {order.orderBalance > 0 ? (
                            <span className="text-destructive font-medium">{order.orderBalance.toFixed(3)}</span>
                          ) : (
                            <span className="text-green-600">—</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={(STATUS_COLORS[order.status] ?? "secondary") as "default"}>
                            {order.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {format(new Date(order.recDate), "dd/MM/yy")}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Active Sessions — single-active-session admin override (low-prominence) */}
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold text-[#64748b] flex items-center gap-2">
            <Monitor className="h-4 w-4" /> Active Sessions
          </CardTitle>
        </CardHeader>
        <CardContent>
          {activeSessions.length === 0 ? (
            <p style={{ color: "#94a3b8", fontSize: "13px", margin: 0 }}>No active sessions.</p>
          ) : (
            <div className="overflow-x-auto">
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid #e2e8f0", textAlign: "left", color: "#64748b" }}>
                    <th style={{ padding: "8px 10px", fontWeight: 600 }}>Email</th>
                    <th style={{ padding: "8px 10px", fontWeight: 600 }}>Logged in at</th>
                    <th style={{ padding: "8px 10px", fontWeight: 600 }}>Last seen</th>
                    <th style={{ padding: "8px 10px", fontWeight: 600 }}>Device</th>
                    <th style={{ padding: "8px 10px", fontWeight: 600 }} />
                  </tr>
                </thead>
                <tbody>
                  {activeSessions.map((s) => (
                    <tr key={s.id} style={{ borderBottom: "1px solid #f1f5f9", color: "#334155" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 500 }}>{s.email}</td>
                      <td style={{ padding: "8px 10px" }}>{format(new Date(s.loggedInAt), "dd MMM yyyy HH:mm")}</td>
                      <td style={{ padding: "8px 10px" }}>{format(new Date(s.lastSeenAt), "dd MMM HH:mm")}</td>
                      <td style={{ padding: "8px 10px", maxWidth: "260px", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "#94a3b8" }} title={s.deviceInfo ?? ""}>
                        {s.deviceInfo ?? "—"}
                      </td>
                      <td style={{ padding: "8px 10px", textAlign: "right" }}>
                        <button
                          type="button"
                          onClick={() => forceLogout(s.id)}
                          disabled={forcingId === s.id}
                          style={{
                            display: "inline-flex", alignItems: "center", gap: "5px",
                            background: "white", border: "1px solid #fecaca", color: "#dc2626",
                            borderRadius: "6px", padding: "5px 10px", fontSize: "12px", fontWeight: 600,
                            cursor: forcingId === s.id ? "not-allowed" : "pointer",
                          }}
                        >
                          {forcingId === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
                          Force Logout
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* FIX 4: bulk Tamil message preview before sending */}
      <WhatsAppPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        message={previewMsg}
        loading={previewLoading}
        sending={sendingAll}
        bulk
        bulkCount={previewCount}
        onSend={() => handleSendAllAlerts()}
      />
    </div>
  );
}
