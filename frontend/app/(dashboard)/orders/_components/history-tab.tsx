"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Eye, Printer, Search, Download, Package, ChevronRight, ChevronDown } from "lucide-react";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { type BillOrder } from "@/components/order-bill";
import { OrderBillView } from "@/components/order-bill-view";
import { PrintArea } from "@/components/print-area";
import { PrintOrderTable, PRINT_COLUMNS } from "@/components/print-order-table";
import { groupOrdersByBill } from "@/lib/group-orders-by-bill";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { apiFetch } from "@/lib/api";

interface HistoryOrder {
  id: string; tokenNo: number; billNo: string; recDate: string; createdAt: string;
  contactNo: string; weight: number; finalWeight: number;
  finishedWeight: number | null; wastage: number; totalWeight: number | null;
  orderBalance: number; makingCharges: number; length: string | null; lengthUnit: string;
  seal: string | null; expectedDelivery: string | null; status: string;
  fineness: number; touchType: string | null; touchValue: number | null; customPurity: number | null;
  customer: { id: string; name: string; city: string | null; phone: string | null };
  model: { id: string; name: string } | null;
  employee: { id: string; name: string } | null;
  duePayments?: { amountPaid: number; balanceDue: number; paidAt: string; notes: string | null }[];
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

export function HistoryTab() {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [detail, setDetail] = useState<HistoryOrder | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [printingAll, setPrintingAll] = useState(false);
  useEffect(() => {
    const after = () => setPrintingAll(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrintAll = () => { setPrintingAll(true); setTimeout(() => window.print(), 120); };

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["orders", "history", search, from, to],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (search) params.set("search", search);
      if (from) params.set("from", from);
      if (to) params.set("to", to);
      const res = await apiFetch(`/orders/history?${params.toString()}`);
      if (!res.ok) throw new Error("Failed to load history");
      return ((await res.json()).data ?? []) as HistoryOrder[];
    },
  });

  // One row per bill (multi-item orders collapse into a single group).
  const groups = useMemo(() => groupOrdersByBill(orders), [orders]);
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key); else n.add(key);
      return n;
    });

  const exportCSV = () => {
    const headers = [
      "Token No", "Bill No", "Date", "Customer", "Area", "Model", "Weight",
      "Final Wt", "Finished Wt", "Wastage", "Total Wt", "Balance", "Status", "Employee",
    ];
    const rows = orders.map((o) => [
      o.tokenNo, o.billNo, format(new Date(o.recDate), "dd/MM/yyyy"), o.customer.name,
      o.customer.city ?? "", o.model?.name ?? "", formatMeasuredWeight(o.weight), o.finalWeight.toFixed(3),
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
                padding: "0 12px", borderRadius: "6px", border: "1px solid var(--c-primary)",
                background: "var(--ord-card)", color: "var(--c-primary)", fontSize: "12px",
                fontWeight: 600, cursor: "pointer",
              }}>
              <Download size={14} /> Export CSV
            </button>
            <button onClick={handlePrintAll} disabled={orders.length === 0}
              style={{
                display: "inline-flex", alignItems: "center", gap: "6px", height: "32px",
                padding: "0 12px", borderRadius: "6px", border: "1px solid var(--c-primary)",
                background: "var(--ord-card)", color: "var(--c-primary)", fontSize: "12px",
                fontWeight: 600, cursor: orders.length === 0 ? "not-allowed" : "pointer",
                opacity: orders.length === 0 ? 0.6 : 1,
              }}>
              <Printer size={14} /> Print All History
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
                {groups.map((grp, i) => {
                  const p = grp.primary;
                  const multi = grp.items.length > 1;
                  const finalSum = grp.items.reduce((s, it) => s + it.finalWeight, 0);
                  // Bill-level weights SUM across all items in the group.
                  const sumFinished = grp.items.reduce((s, it) => s + (it.finishedWeight ?? 0), 0);
                  const sumWastage = grp.items.reduce((s, it) => s + it.wastage, 0);
                  const sumTotalW = sumFinished + sumWastage;
                  const anyCompleted = grp.items.some((it) => it.finishedWeight != null);
                  const billBalance = sumTotalW - p.weight;
                  const isOpen = expanded.has(grp.key);
                  return (
                    <Fragment key={grp.key}>
                      <tr
                        onClick={() => setDetail(p)}
                        className="anim-row"
                        style={{
                          ["--row-index" as string]: i,
                          background: i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                          borderBottom: "1px solid var(--ord-divider)", cursor: "pointer",
                        } as React.CSSProperties}
                        onMouseOver={(e) => { e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                        onMouseOut={(e) => { e.currentTarget.style.background = i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)"; }}
                      >
                        <td style={{ ...td, height: "42px", color: "#c8960c", fontWeight: 700 }}>{grp.tokenNo}</td>
                        <td style={td}>{grp.billNo}</td>
                        <td style={td}>{format(new Date(p.recDate), "dd/MM/yy")}</td>
                        <td style={{ ...td, color: "var(--ord-text)", fontWeight: 500 }}>{p.customer.name}</td>
                        <td style={{ ...td, color: "var(--ord-text-muted)" }}>{p.customer.city ?? "—"}</td>
                        <td style={td}>
                          {p.model?.name ?? "—"}{multi ? ` +${grp.items.length - 1} more` : ""}
                          {multi && (
                            <span style={{
                              marginLeft: "6px", background: "var(--c-primary-light)", color: "var(--c-primary)",
                              fontSize: "10px", fontWeight: 700, padding: "1px 7px", borderRadius: "10px",
                            }}>
                              {grp.items.length} items
                            </span>
                          )}
                        </td>
                        <td style={td}>{formatMeasuredWeight(p.weight)}</td>
                        <td style={td}>{finalSum.toFixed(3)}</td>
                        <td style={td}>{anyCompleted ? sumFinished.toFixed(3) : "—"}</td>
                        <td style={td}>{anyCompleted ? sumWastage.toFixed(3) : "—"}</td>
                        <td style={td}>{anyCompleted ? sumTotalW.toFixed(3) : "—"}</td>
                        <td style={{ ...td, color: balColor(billBalance), fontWeight: 700 }}>{billBalance.toFixed(3)}</td>
                        <td style={td}><StatusBadge status={p.status} /></td>
                        <td style={td}>{p.employee?.name ?? "—"}</td>
                        <td style={{ ...td, textAlign: "center" }}>
                          <div style={{ display: "inline-flex", gap: "4px" }}>
                            {multi && (
                              <button onClick={(e) => { e.stopPropagation(); toggle(grp.key); }} title={isOpen ? "Collapse items" : "Expand items"}
                                style={{ width: "28px", height: "28px", borderRadius: "4px", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                                {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                              </button>
                            )}
                            <button onClick={(e) => { e.stopPropagation(); setDetail(p); }} title="View bill"
                              style={{ width: "28px", height: "28px", borderRadius: "4px", border: "none", background: "transparent", color: "var(--c-primary)", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                              <Eye size={15} />
                            </button>
                            <button onClick={(e) => { e.stopPropagation(); setDetail(p); setTimeout(() => window.print(), 150); }} title="Print bill"
                              style={{ width: "28px", height: "28px", borderRadius: "4px", border: "none", background: "transparent", color: "#64748b", cursor: "pointer", display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                              <Printer size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                      {multi && isOpen && grp.items.map((it) => (
                        <tr key={it.id} style={{ background: "var(--ord-bg)", borderBottom: "1px solid var(--ord-divider)" }}>
                          <td style={td} />
                          <td style={td} />
                          <td style={td} colSpan={4}>
                            <span style={{ color: "#94a3b8", marginRight: "6px" }}>↳</span>{it.model?.name ?? "—"}
                          </td>
                          <td style={td}>{formatMeasuredWeight(it.weight)}</td>
                          <td style={td}>{it.finalWeight.toFixed(3)}</td>
                          <td style={td} colSpan={7} />
                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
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
            <div style={{ maxHeight: "70vh", overflowY: "auto" }}>
              <div style={{ border: "1px solid #e2e8f0", borderRadius: "8px" }}>
                <OrderBillView billNo={detail.billNo} tokenNo={detail.tokenNo} fallback={orders.filter((o) => o.billNo === detail.billNo && o.tokenNo === detail.tokenNo) as unknown as BillOrder[]} />
              </div>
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

      {/* Print source for the bill (revealed by @media print) */}
      {detail && <PrintArea active={!printingAll}><OrderBillView billNo={detail.billNo} tokenNo={detail.tokenNo} fallback={orders.filter((o) => o.billNo === detail.billNo && o.tokenNo === detail.tokenNo) as unknown as BillOrder[]} /></PrintArea>}

      {/* Print All History — same consolidated multi-item table format as Reports tabs */}
      <PrintArea active={printingAll}>
        {printingAll && (
          <PrintOrderTable
            title="Order History"
            orders={orders as unknown as (BillOrder & { id: string })[]}
            columns={PRINT_COLUMNS.history}
          />
        )}
      </PrintArea>
    </div>
  );
}
