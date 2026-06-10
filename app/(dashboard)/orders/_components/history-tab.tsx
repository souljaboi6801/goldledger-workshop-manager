"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Eye, Printer, Search, Download, Package } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Gold Jewellery";

interface HistoryOrder {
  id: string; tokenNo: number; billNo: string; recDate: string; createdAt: string;
  contactNo: string; weight: number; finalWeight: number;
  finishedWeight: number | null; wastage: number; totalWeight: number | null;
  orderBalance: number; makingCharges: number; length: number; lengthUnit: string;
  seal: string | null; expectedDelivery: string | null; status: string;
  customer: { id: string; name: string; city: string | null; phone: string };
  model: { id: string; name: string } | null;
  employee: { id: string; name: string } | null;
}

const TH: React.CSSProperties = {
  padding: "0 12px", height: "34px", textAlign: "left",
  color: "var(--ord-thead-text)", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.06em", textTransform: "uppercase",
  whiteSpace: "nowrap", borderBottom: "1px solid var(--ord-thead-border)",
};
const td: React.CSSProperties = { padding: "0 12px", whiteSpace: "nowrap", color: "var(--ord-text-secondary)" };

function balColor(b: number) {
  return b > 0 ? "#dc2626" : b < 0 ? "#2563aa" : "#16a34a";
}

function StatusBadge({ status }: { status: string }) {
  const completed = status === "completed";
  return (
    <span style={{
      background: completed ? "#dcfce7" : "#f1f5f9",
      color: completed ? "#14532d" : "#475569",
      fontSize: "11px", fontWeight: 600, padding: "2px 8px", borderRadius: "20px",
      textTransform: "capitalize", whiteSpace: "nowrap",
    }}>{status}</span>
  );
}

/* ── Bill receipt rows ── */
const billLabel: React.CSSProperties = { color: "#64748b", fontSize: "13px" };
const billValue: React.CSSProperties = { color: "#0f172a", fontSize: "13px", fontWeight: 500 };
const sectionLabel: React.CSSProperties = {
  fontSize: "10px", fontWeight: 700, color: "#94a3b8",
  letterSpacing: "0.1em", textTransform: "uppercase", margin: "0 0 8px 0",
};
const divider: React.CSSProperties = { borderTop: "1px dashed #e2e8f0", margin: "14px 0" };

function BillRow({ label, value, valueStyle }: { label: string; value: React.ReactNode; valueStyle?: React.CSSProperties }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: "6px" }}>
      <span style={billLabel}>{label}</span>
      <span style={{ ...billValue, ...valueStyle }}>{value}</span>
    </div>
  );
}

export function HistoryTab() {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [detail, setDetail] = useState<HistoryOrder | null>(null);

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["orders", "history", search, from, to],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const res = await fetch(`/api/orders/history?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load history");
      return ((await res.json()).data ?? []) as HistoryOrder[];
    },
  });

  const exportCSV = () => {
    const headers = [
      "Token No", "Bill No", "Date", "Customer", "Area", "Model", "Weight",
      "Final Wt", "Finished Wt", "Wastage", "Total Wt", "Balance", "Status", "Employee",
    ];
    const rows = orders.map((o) => [
      o.tokenNo, o.billNo, format(new Date(o.recDate), "dd/MM/yyyy"), o.customer.name,
      o.customer.city ?? "", o.model?.name ?? "", o.weight.toFixed(3), o.finalWeight.toFixed(3),
      o.finishedWeight?.toFixed(3) ?? "", o.wastage.toFixed(3), o.totalWeight?.toFixed(3) ?? "",
      o.orderBalance.toFixed(3), o.status, o.employee?.name ?? "",
    ]);
    const csv = [headers, ...rows]
      .map((r) => r.map((c) => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `order-history-${format(new Date(), "yyyy-MM-dd")}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="anim-fade" style={{ padding: "20px", background: "var(--ord-bg)", minHeight: "100%" }}>
      <div className="card-hover" style={{
        background: "var(--ord-card)", borderRadius: "10px",
        border: "1px solid var(--ord-border)", overflow: "hidden",
        display: "flex", flexDirection: "column",
      }}>
        {/* Header */}
        <div style={{
          background: "var(--ord-card)", borderBottom: "1px solid var(--ord-border)",
          padding: "14px 16px", display: "flex", flexWrap: "wrap", gap: "10px",
          justifyContent: "space-between", alignItems: "center",
        }}>
          <span style={{ color: "#1e3a5f", fontSize: "12px", fontWeight: 700, letterSpacing: "0.1em" }}>
            ORDER HISTORY
          </span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center" }}>
            <div style={{ position: "relative" }}>
              <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
              <input value={search} onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by customer or order..."
                style={{
                  width: "220px", height: "32px", border: "1px solid var(--ord-border)",
                  borderRadius: "6px", fontSize: "12px", padding: "0 10px 0 30px",
                  background: "var(--ord-input-bg)", color: "var(--ord-text)", outline: "none",
                }} />
            </div>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} title="From date"
              style={{ height: "32px", border: "1px solid var(--ord-border)", borderRadius: "6px", fontSize: "12px", padding: "0 8px", background: "var(--ord-input-bg)", color: "var(--ord-text)", outline: "none" }} />
            <span style={{ color: "var(--ord-text-muted)", fontSize: "12px" }}>–</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} title="To date"
              style={{ height: "32px", border: "1px solid var(--ord-border)", borderRadius: "6px", fontSize: "12px", padding: "0 8px", background: "var(--ord-input-bg)", color: "var(--ord-text)", outline: "none" }} />
            <button onClick={exportCSV}
              style={{
                display: "inline-flex", alignItems: "center", gap: "6px", height: "32px",
                padding: "0 12px", borderRadius: "6px", border: "1px solid #2d6a9f",
                background: "var(--ord-card)", color: "#2d6a9f", fontSize: "12px",
                fontWeight: 600, cursor: "pointer",
              }}>
              <Download size={14} /> Export CSV
            </button>
          </div>
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflowX: "auto" }}>
          {isLoading ? (
            <div style={{ padding: "12px" }}>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="shimmer-bar" style={{ height: "42px", borderRadius: "4px", marginBottom: "4px" }} />
              ))}
            </div>
          ) : orders.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "200px", gap: "8px" }}>
              <Package size={40} style={{ color: "#cbd5e1" }} />
              <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0 }}>No completed or delivered orders</p>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ background: "var(--ord-thead-bg)" }}>
                  {["Token No", "Bill No", "Date", "Customer Name", "Area", "Model", "Weight", "Final Wg", "Finished Wt", "Wastage", "Total Wt", "Balance", "Status", "Employee", "Action"].map((h) => (
                    <th key={h} style={TH}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {orders.map((o, i) => (
                  <tr key={o.id}
                    onClick={() => setDetail(o)}
                    className="anim-row"
                    style={{
                      ["--row-index" as string]: i,
                      background: i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                      borderBottom: "1px solid var(--ord-divider)", cursor: "pointer",
                    } as React.CSSProperties}
                    onMouseOver={(e) => { e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                    onMouseOut={(e) => { e.currentTarget.style.background = i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)"; }}
                  >
                    <td style={{ ...td, height: "42px", color: "#c8960c", fontWeight: 700 }}>{o.tokenNo}</td>
                    <td style={td}>{o.billNo}</td>
                    <td style={td}>{format(new Date(o.recDate), "dd/MM/yy")}</td>
                    <td style={{ ...td, color: "var(--ord-text)", fontWeight: 500 }}>{o.customer.name}</td>
                    <td style={{ ...td, color: "var(--ord-text-muted)" }}>{o.customer.city ?? "—"}</td>
                    <td style={td}>{o.model?.name ?? "—"}</td>
                    <td style={td}>{o.weight.toFixed(3)}</td>
                    <td style={td}>{o.finalWeight.toFixed(3)}</td>
                    <td style={td}>{o.finishedWeight?.toFixed(3) ?? "—"}</td>
                    <td style={td}>{o.wastage.toFixed(3)}</td>
                    <td style={td}>{o.totalWeight?.toFixed(3) ?? "—"}</td>
                    <td style={{ ...td, color: balColor(o.orderBalance), fontWeight: 700 }}>{o.orderBalance.toFixed(3)}</td>
                    <td style={td}><StatusBadge status={o.status} /></td>
                    <td style={td}>{o.employee?.name ?? "—"}</td>
                    <td style={{ ...td, textAlign: "center" }}>
                      <div style={{ display: "inline-flex", gap: "4px" }}>
                        <button onClick={(e) => { e.stopPropagation(); setDetail(o); }} title="View bill"
                          style={{ width: "28px", height: "28px", borderRadius: "4px", border: "none", background: "transparent", color: "#2d6a9f", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                          <Eye size={15} />
                        </button>
                        <button onClick={(e) => { e.stopPropagation(); setDetail(o); setTimeout(() => window.print(), 150); }} title="Print bill"
                          style={{ width: "28px", height: "28px", borderRadius: "4px", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                          <Printer size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Detail / bill modal */}
      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="anim-scale" style={{ maxWidth: "600px" }}>
          <DialogHeader>
            <DialogTitle>Order Bill — Token #{detail?.tokenNo}</DialogTitle>
          </DialogHeader>

          {detail && (
            <div id="print-bill" style={{ background: "white", padding: "8px 4px" }}>
              <p style={{ fontSize: "18px", fontWeight: 700, textAlign: "center", color: "#1e3a5f", margin: 0 }}>
                {SHOP_NAME}
              </p>
              <p style={{ fontSize: "12px", textAlign: "center", color: "#64748b", margin: "2px 0 0 0" }}>
                Gold Jewellery Shop
              </p>

              <div style={divider} />
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <BillRow label="Token:" value={String(detail.tokenNo).padStart(3, "0")} />
                <BillRow label="Bill:" value={detail.billNo} />
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <BillRow label="Date:" value={format(new Date(detail.recDate), "dd MMM yyyy")} />
                <BillRow label="Time:" value={format(new Date(detail.recDate), "HH:mm:ss")} />
              </div>

              <div style={divider} />
              <p style={sectionLabel}>Customer Details</p>
              <BillRow label="Name:" value={detail.customer.name} />
              <BillRow label="Contact:" value={detail.customer.phone} />
              <BillRow label="Area:" value={detail.customer.city ?? "—"} />

              <div style={divider} />
              <p style={sectionLabel}>Order Details</p>
              <BillRow label="Model:" value={detail.model?.name ?? "—"} />
              <BillRow label="Karat/Seal:" value={detail.seal ?? "—"} />
              <BillRow label="Length:" value={`${detail.length.toFixed(2)} ${detail.lengthUnit}`} />

              <div style={divider} />
              <p style={sectionLabel}>Weight Details</p>
              <BillRow label="Weight Given:" value={`${detail.weight.toFixed(3)} g`} />
              <BillRow label="Final Weight:" value={`${detail.finalWeight.toFixed(3)} g`} />
              <BillRow label="Finished Weight:" value={`${(detail.finishedWeight ?? 0).toFixed(3)} g`} />
              <BillRow label="Wastage:" value={`${detail.wastage.toFixed(3)} g`} />
              <BillRow label="Total Weight:" value={`${(detail.totalWeight ?? 0).toFixed(3)} g`} />
              <BillRow label="Balance:" value={`${detail.orderBalance.toFixed(3)} g`}
                valueStyle={{ color: balColor(detail.orderBalance), fontWeight: 700 }} />

              <div style={divider} />
              <BillRow label="Making Charges:" value={`₹${detail.makingCharges.toLocaleString("en-IN")}`} />
              <BillRow label="Employee:" value={detail.employee?.name ?? "—"} />

              <div style={divider} />
              <BillRow label="Status:" value={`${detail.status === "completed" ? "✓ Completed" : "✓ Delivered"}`} />
              {detail.expectedDelivery && (
                <BillRow label="Expected Delivery:" value={format(new Date(detail.expectedDelivery), "dd MMM yyyy")} />
              )}
            </div>
          )}

          <DialogFooter>
            <button onClick={() => setDetail(null)}
              style={{ height: "36px", padding: "0 16px", borderRadius: "6px", border: "1px solid var(--ord-border)", background: "var(--ord-card)", color: "var(--ord-text-secondary)", fontSize: "13px", fontWeight: 500, cursor: "pointer" }}>
              Close
            </button>
            <button onClick={() => window.print()} className="btn-lift"
              style={{ height: "36px", padding: "0 18px", borderRadius: "6px", border: "none", background: "#1e3a5f", color: "white", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Printer size={15} /> Print Bill
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
