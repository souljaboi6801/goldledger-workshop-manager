"use client";

export const dynamic = "force-dynamic";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  FileText, Users, Package, Truck, ChevronDown, ChevronRight, Search, Eye, Printer,
  IndianRupee, Inbox, Clock, Cog, CheckCircle, CalendarDays,
} from "lucide-react";
import { groupOrdersByBill } from "@/lib/group-orders-by-bill";
import { describeDue, dueTimeline, getOrderCurrentDue } from "@/lib/order-due";
import { apiFetch } from "@/lib/api";
import { CustomerOrdersPrintSection, EmployeeOrdersPrintSection } from "@/components/customer-orders-print";
import { PrintOrderTable, PRINT_COLUMNS, type PrintCol } from "@/components/print-order-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { formatDate } from "@/lib/utils";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { type BillOrder } from "@/components/order-bill";
import { OrderBillView } from "@/components/order-bill-view";
import { PrintArea } from "@/components/print-area";

type ReportRow = BillOrder & { id: string };

const orderBadge: Record<string, { bg: string; color: string; label: string }> = {
  receiving:  { bg: "#dbeafe", color: "#1e40af", label: "Receiving" },
  pending:    { bg: "#fef3c7", color: "#92400e", label: "Pending" },
  processing: { bg: "#ede9fe", color: "#5b21b6", label: "Processing" },
  completed:  { bg: "#dcfce7", color: "#14532d", label: "Completed" },
  delivered:  { bg: "#f1f5f9", color: "#475569", label: "Delivered" },
  rework:     { bg: "#fee2e2", color: "#991b1b", label: "Rework" },
};

function MiniStatus({ status }: { status: string }) {
  const s = orderBadge[status] ?? { bg: "#f1f5f9", color: "#475569", label: status };
  return (
    <span style={{ background: s.bg, color: s.color, fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "20px", whiteSpace: "nowrap" }}>
      {s.label}
    </span>
  );
}

/* ─── Shared search + date-range filter bar ──────────────────────── */
function filterByDateAndName(o: ReportRow, search: string, from: string, to: string): boolean {
  if (search.trim() && !(o.customer?.name ?? "").toLowerCase().includes(search.trim().toLowerCase())) return false;
  const d = o.recDate ? new Date(o.recDate) : null;
  if (from && d && d < new Date(from)) return false;
  if (to && d && d > new Date(`${to}T23:59:59.999`)) return false;
  return true;
}

function FilterBar({ search, setSearch, from, setFrom, to, setTo, rightSlot }: {
  search: string; setSearch: (v: string) => void;
  from: string; setFrom: (v: string) => void;
  to: string; setTo: (v: string) => void;
  rightSlot?: React.ReactNode;
}) {
  return (
    <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
      <div style={{ position: "relative", width: "280px", maxWidth: "100%" }}>
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by customer name..." className="pl-9" />
      </div>
      <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" title="From date" />
      <span style={{ color: "#94a3b8" }}>–</span>
      <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" title="To date" />
      {rightSlot}
    </div>
  );
}

/* ─── Reusable bill list: View + Print only, whole row clickable ──── */
const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

function BillOrdersTable({ orders, isLoading, emptyText = "No orders found", tabName = "Orders", showStatus = true, printColumns, showPrintAll = true, givenFinished = false }: {
  orders: ReportRow[]; isLoading: boolean; emptyText?: string; tabName?: string; showStatus?: boolean;
  printColumns?: PrintCol[]; showPrintAll?: boolean;
  /* Delivery tab: split the single "Weight" column into "Given Weight" + "Finished Weight". */
  givenFinished?: boolean;
}) {
  const [selected, setSelected] = useState<ReportRow | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  // What the hidden #print-area should render for the next window.print():
  // 'bill' = full OrderBill (View modal), 'row' = a single table row, 'all' = whole table.
  const [printMode, setPrintMode] = useState<"bill" | "row" | "all" | null>(null);
  const [printRow, setPrintRow] = useState<ReportRow | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // One row per bill (multi-item orders collapse into a single group, id-asc sorted).
  const groups = useMemo(() => groupOrdersByBill(orders), [orders]);
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key); else n.add(key);
      return n;
    });

  // Clear our print-area after printing so it never collides with the other
  // print-areas mounted in the same view (customer-summary / all-customers).
  useEffect(() => {
    const after = () => setPrintMode(null);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  const openView = (o: ReportRow) => { setSelected(o); setViewOpen(true); };
  // FIX 2: per-row Print prints the relevant table columns (not the full bill)
  const printRowOnly = (o: ReportRow) => { setPrintRow(o); setPrintMode("row"); setTimeout(() => window.print(), 120); };
  const printBill = () => { setPrintMode("bill"); setTimeout(() => window.print(), 120); };
  const printAll = () => { setPrintMode("all"); setTimeout(() => window.print(), 120); };

  const th: React.CSSProperties = {
    background: "#f8fafc", color: "#64748b", fontSize: "11px", fontWeight: 700,
    letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "left",
    padding: "10px 14px", whiteSpace: "nowrap",
  };
  const td: React.CSSProperties = { padding: "10px 14px", fontSize: "12px", color: "#334155", whiteSpace: "nowrap" };
  const actBtn: React.CSSProperties = {
    background: "white", border: "1px solid #e2e8f0", color: "var(--c-primary)",
    borderRadius: "4px", padding: "4px 10px", fontSize: "11px", fontWeight: 500,
    cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px",
  };
  // Resolve a row to its full bill GROUP (all items sharing billNo+tokenNo) so the
  // bill is always consolidated — never a confusing per-item view with 0.000g fields.
  const billGroup = (row: ReportRow): ReportRow[] =>
    orders.filter((o) => o.billNo === row.billNo && o.tokenNo === row.tokenNo);
  const printCols = printColumns ?? PRINT_COLUMNS.delivery;
  const colCount = givenFinished ? 13 : 10;
  const headers = givenFinished
    ? ["Bill No", "Token", "Date", "Customer", "Phone", "Model", "Given Weight", "Finished Weight", "Wastage", "Total Weight", "Status", "Due", "Actions"]
    : ["Bill No", "Token", "Date", "Customer", "Phone", "Model", "Weight", "Status", "Due", "Actions"];

  return (
    <>
      <div className="rounded-md border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
              {headers.map((h) => (
                <th key={h} style={th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>{Array.from({ length: colCount }).map((_, j) => <td key={j} style={{ padding: "10px 14px" }}><Skeleton className="h-5 w-full" /></td>)}</tr>
              ))
            ) : groups.length === 0 ? (
              <tr><td colSpan={colCount} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>{emptyText}</td></tr>
            ) : (
              groups.map((grp) => {
                const p = grp.primary;
                const multi = grp.items.length > 1;
                const isOpen = expanded.has(grp.key);
                const dueInfo = getOrderCurrentDue(grp.items);
                const dueColor = dueInfo.settled ? "#16a34a" : dueInfo.remaining > 0 ? "#dc2626" : "#2563aa";
                const dueLabel = dueInfo.settled ? "✓ Clear" : dueInfo.remaining > 0 ? `${dueInfo.remaining.toFixed(3)}g` : `-${Math.abs(dueInfo.remaining).toFixed(3)}g`;
                const baseBg = multi ? "#f7faff" : "transparent";
                // Bill-level weights SUM across all items in the group.
                const sumFinished = grp.items.reduce((s, it) => s + (it.finishedWeight ?? 0), 0);
                const sumWastage = grp.items.reduce((s, it) => s + (it.wastage ?? 0), 0);
                const sumTotalW = sumFinished + sumWastage;
                const anyCompleted = grp.items.some((it) => it.finishedWeight != null);
                return (
                  <React.Fragment key={grp.key}>
                    <tr
                      onClick={() => openView(p)}
                      style={{ borderBottom: "1px solid #eef2f7", cursor: "pointer", background: baseBg }}
                      onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
                      onMouseOut={(e) => (e.currentTarget.style.background = baseBg)}
                    >
                      <td style={{ ...td, color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace" }}>{grp.billNo}</td>
                      <td style={{ ...td, color: "#B8860B", fontWeight: 700 }}>{grp.tokenNo}</td>
                      <td style={td}>{formatDate(p.recDate)}</td>
                      <td style={{ ...td, color: "#0f172a", fontWeight: 500 }}>{p.customer?.name ?? "—"}</td>
                      <td style={td}>{p.customer?.phone || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span>}</td>
                      <td style={td}>
                        {p.model?.name ?? "—"}{multi ? ` +${grp.items.length - 1} more` : ""}
                        {multi && (
                          <span style={{ marginLeft: "6px", background: "var(--c-primary-light)", color: "var(--c-primary)", fontSize: "10px", fontWeight: 700, padding: "1px 7px", borderRadius: "10px" }}>
                            {grp.items.length} items
                          </span>
                        )}
                      </td>
                      {givenFinished ? (
                        <>
                          <td style={td}>{p.phoneOrder || !p.weight ? "—" : `${formatMeasuredWeight(p.weight)}g`}</td>
                          <td style={td}>{sumFinished > 0 ? `${sumFinished.toFixed(3)}g` : "—"}</td>
                          <td style={td}>{anyCompleted ? `${sumWastage.toFixed(3)}g` : "—"}</td>
                          <td style={td}>{sumTotalW > 0 ? `${sumTotalW.toFixed(3)}g` : "—"}</td>
                        </>
                      ) : (
                        <td style={td}>{p.phoneOrder ? "—" : `${(p.weight ?? 0).toFixed(3)}g`}</td>
                      )}
                      <td style={td}>{showStatus ? <MiniStatus status={p.status} /> : "—"}</td>
                      <td style={{ ...td, color: dueColor, fontWeight: 600 }}>{dueLabel}</td>
                      <td style={td}>
                        <div style={{ display: "flex", gap: "6px" }} onClick={(e) => e.stopPropagation()}>
                          {multi && (
                            <button type="button" style={actBtn} onClick={() => toggle(grp.key)} title={isOpen ? "Collapse" : "Expand items"}>
                              {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                            </button>
                          )}
                          <button type="button" style={actBtn} onClick={() => openView(p)}
                            onMouseOver={(e) => (e.currentTarget.style.background = "var(--c-primary-light)")}
                            onMouseOut={(e) => (e.currentTarget.style.background = "white")}>
                            <Eye size={14} /> View
                          </button>
                          <button type="button" style={actBtn} onClick={() => printRowOnly(p)}
                            onMouseOver={(e) => (e.currentTarget.style.background = "var(--c-primary-light)")}
                            onMouseOut={(e) => (e.currentTarget.style.background = "white")}>
                            <Printer size={14} /> Print
                          </button>
                        </div>
                      </td>
                    </tr>
                    {multi && isOpen && grp.items.map((it) => (
                      <tr key={it.id} style={{ background: "#f8fafc", borderBottom: "1px solid #eef2f7" }}>
                        <td style={td} />
                        <td style={td} />
                        <td style={td} colSpan={colCount - 3}>
                          <span style={{ color: "#94a3b8", marginRight: "6px" }}>↳</span>{it.model?.name ?? "—"}
                          {(it.finalWeight ?? 0) > 0 ? <span style={{ color: "#94a3b8" }}> — Final: {(it.finalWeight ?? 0).toFixed(3)}g</span> : null}
                        </td>
                        <td style={td} />
                      </tr>
                    ))}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Print All — same consolidated multi-item format as the Customer report */}
      {showPrintAll && !isLoading && orders.length > 0 && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" onClick={printAll}
            style={{ background: "white", border: "1px solid var(--c-primary)", color: "var(--c-primary)", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}
            onMouseOver={(e) => (e.currentTarget.style.background = "var(--c-primary-light)")}
            onMouseOut={(e) => (e.currentTarget.style.background = "white")}>
            <Printer size={15} /> Print All {tabName}
          </button>
        </div>
      )}

      {/* Hidden print source (revealed by the @media print rules) */}
      <PrintArea active={printMode !== null}>
        {printMode === "bill" && selected && <OrderBillView billNo={selected.billNo} tokenNo={selected.tokenNo} fallback={billGroup(selected)} />}
        {printMode === "all" && <PrintOrderTable title={`${tabName} Report`} orders={orders} columns={printCols} />}
        {printMode === "row" && printRow && <PrintOrderTable title={`${tabName} Report`} orders={billGroup(printRow)} columns={printCols} />}
      </PrintArea>

      {/* View modal */}
      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader><DialogTitle>Order Bill</DialogTitle></DialogHeader>
          <div style={{ maxHeight: "70vh", overflowY: "auto" }}>
            {selected && <div style={{ border: "1px solid #e2e8f0", borderRadius: "8px" }}><OrderBillView billNo={selected.billNo} tokenNo={selected.tokenNo} fallback={billGroup(selected)} /></div>}
          </div>
          <DialogFooter>
            <div style={{ display: "flex", gap: "8px", width: "100%" }}>
              <button type="button" onClick={() => setViewOpen(false)}
                style={{ background: "white", color: "#475569", border: "1px solid #e2e8f0", height: "36px", padding: "0 16px", borderRadius: "6px", fontSize: "13px", fontWeight: 500, cursor: "pointer" }}>
                Close
              </button>
              <button type="button" onClick={printBill}
                style={{ marginLeft: "auto", background: "var(--c-primary)", color: "white", border: "none", height: "36px", padding: "0 18px", borderRadius: "6px", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <Printer size={14} /> Print Bill
              </button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ─── A status report tab (mirrors an Orders Management tab) ──────── */
function StatusReportTab({ status, emptyText, tabName }: { status: string; emptyText: string; tabName: string }) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-status", status],
    queryFn: async () => {
      const res = await apiFetch(`/reports?status=${status}`);
      if (!res.ok) return [] as ReportRow[];
      return ((await res.json()).data ?? []) as ReportRow[];
    },
  });
  const rows = data.filter((o) => filterByDateAndName(o, search, from, to));
  // delivered status uses the "delivery" column preset key
  const isDelivery = status === "delivered";
  const colKey = isDelivery ? "delivery" : status;
  return (
    <div className="space-y-3">
      <FilterBar search={search} setSearch={setSearch} from={from} setFrom={setFrom} to={to} setTo={setTo} />
      <BillOrdersTable orders={rows} isLoading={isLoading} emptyText={emptyText} tabName={tabName} printColumns={PRINT_COLUMNS[colKey]} givenFinished={isDelivery} />
    </div>
  );
}

/* ─── FIX 4: merged Receiving & Pending tab ──────────────────────── */
function ReceivingPendingReport() {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-receiving-pending"],
    queryFn: async () => {
      const res = await apiFetch("/reports/receiving-pending");
      if (!res.ok) return [] as ReportRow[];
      return ((await res.json()).data ?? []) as ReportRow[];
    },
  });
  const rows = data.filter((o) => filterByDateAndName(o, search, from, to));
  return (
    <div className="space-y-3">
      <FilterBar search={search} setSearch={setSearch} from={from} setFrom={setFrom} to={to} setTo={setTo} />
      <BillOrdersTable orders={rows} isLoading={isLoading} emptyText="No receiving or pending orders" tabName="Receiving & Pending" printColumns={PRINT_COLUMNS.receiving} />
    </div>
  );
}

/* ─── Orders drill-down table (Customers / Employees) ────────────── */
function OrdersDrillTable({ url, customer }: {
  url: string;
  customer?: { name: string; customerCode?: string | null; phone?: string | null; totalDue?: number | null };
}) {
  const { data = [], isLoading } = useQuery({
    queryKey: ["drill-orders", url],
    queryFn: async () => {
      const res = await apiFetch(url);
      if (!res.ok) throw new Error("Failed to load orders");
      const json = await res.json();
      return (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
    },
  });

  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };

  return (
    <div className="space-y-2">
      <BillOrdersTable orders={data} isLoading={isLoading} tabName="Orders" showPrintAll={false} />
      {customer && !isLoading && data.length > 0 && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" onClick={handlePrint}
            style={{ background: "white", border: "1px solid var(--c-primary)", color: "var(--c-primary)", borderRadius: "6px", padding: "7px 14px", fontSize: "12px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <Printer size={14} /> Print All Orders
          </button>
        </div>
      )}
      {customer && (
        <PrintArea active={printing}>
          {printing && (
            <>
              <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
              <h3 style={{ textAlign: "center", margin: "2px 0 14px", fontSize: "13px", color: "#000" }}>Customer Order Summary</h3>
              <CustomerOrdersPrintSection
                name={customer.name} code={customer.customerCode} phone={customer.phone} totalDue={customer.totalDue} orders={data}
              />
              <p style={{ marginTop: "10px", fontSize: "11px", textAlign: "right", color: "#000" }}>
                Generated on {new Date().toLocaleDateString("en-IN")}
              </p>
            </>
          )}
        </PrintArea>
      )}
    </div>
  );
}

/* ─── Employee drill-down: grouped orders an employee worked on ──── */
function EmployeeOrdersTable({ url, employeeName }: { url: string; employeeName?: string }) {
  const { data = [], isLoading } = useQuery({
    queryKey: ["emp-drill-orders", url],
    queryFn: async () => {
      const res = await apiFetch(url);
      if (!res.ok) throw new Error("Failed to load orders");
      const json = await res.json();
      return (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
    },
  });
  const groups = useMemo(() => groupOrdersByBill(data), [data]);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };
  const eth: React.CSSProperties = { background: "#f8fafc", color: "#64748b", fontSize: "11px", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "left", padding: "8px 12px", whiteSpace: "nowrap" };
  const etd: React.CSSProperties = { padding: "8px 12px", fontSize: "12px", color: "#334155", whiteSpace: "nowrap", verticalAlign: "top" };
  const fmtTime = (d?: string | null) => {
    if (!d) return "—";
    const dt = new Date(d);
    return isNaN(dt.getTime()) ? "—" : dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  };
  const wt = (v?: number | null, phone?: boolean) => (phone || !v ? "—" : `${v.toFixed(3)}g`);

  if (isLoading) return <div className="space-y-2">{Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-8 w-full" />)}</div>;
  if (groups.length === 0) return <p style={{ color: "#94a3b8", fontSize: "13px", padding: "8px" }}>No orders found</p>;

  return (
    <div className="space-y-2">
    <div className="rounded-md border overflow-x-auto" style={{ background: "white" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
            {["Bill No", "Token", "Date", "Order Time", "Customer Name", "Mobile No", "Model Name", "Weight", "Final Weight"].map((h) => <th key={h} style={eth}>{h}</th>)}
          </tr>
        </thead>
        <tbody>
          {groups.map((grp) => {
            const p = grp.primary;
            return grp.items.map((it, idx) => {
              const first = idx === 0;
              const last = idx === grp.items.length - 1;
              const rowStyle: React.CSSProperties = {
                background: first ? "#f1f5f9" : "#ffffff",
                borderBottom: last ? "2px solid #cbd5e1" : "1px solid #eef2f7",
              };
              return (
                <tr key={it.id} style={rowStyle}>
                  {first && (
                    <>
                      <td style={{ ...etd, color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace" }} rowSpan={grp.items.length}>{grp.billNo}</td>
                      <td style={{ ...etd, color: "#B8860B", fontWeight: 700 }} rowSpan={grp.items.length}>{grp.tokenNo}</td>
                      <td style={etd} rowSpan={grp.items.length}>{formatDate(p.recDate)}</td>
                      <td style={etd} rowSpan={grp.items.length}>{fmtTime(p.recDate)}</td>
                      <td style={{ ...etd, color: "#0f172a", fontWeight: 500 }} rowSpan={grp.items.length}>{p.customer?.name ?? "—"}</td>
                      <td style={etd} rowSpan={grp.items.length}>{p.customer?.phone || "—"}</td>
                    </>
                  )}
                  <td style={etd}>{it.model?.name ?? "—"}{grp.items.length > 1 && first ? <span style={{ marginLeft: "6px", background: "var(--c-primary-light)", color: "var(--c-primary)", fontSize: "10px", fontWeight: 700, padding: "1px 6px", borderRadius: "10px" }}>{grp.items.length} items</span> : null}</td>
                  {first && <td style={etd} rowSpan={grp.items.length}>{wt(p.weight, p.phoneOrder)}</td>}
                  <td style={etd}>{(it.finalWeight ?? 0) > 0 ? `${(it.finalWeight ?? 0).toFixed(3)}g` : "—"}</td>
                </tr>
              );
            });
          })}
        </tbody>
      </table>
    </div>
      {employeeName && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" onClick={handlePrint}
            style={{ background: "white", border: "1px solid var(--c-primary)", color: "var(--c-primary)", borderRadius: "6px", padding: "7px 14px", fontSize: "12px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
            <Printer size={14} /> Print All Orders
          </button>
        </div>
      )}
      {employeeName && (
        <PrintArea active={printing}>
          {printing && (
            <>
              <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
              <h3 style={{ textAlign: "center", margin: "2px 0 14px", fontSize: "13px", color: "#000" }}>Employee Order Summary</h3>
              <EmployeeOrdersPrintSection name={employeeName} orders={data} />
              <p style={{ marginTop: "10px", fontSize: "11px", textAlign: "right", color: "#000" }}>
                Generated on {new Date().toLocaleDateString("en-IN")}
              </p>
            </>
          )}
        </PrintArea>
      )}
    </div>
  );
}

/* ─── Customers report (expandable + search) ─────────────────────── */
interface CustomerRow {
  customerId: string;
  _count?: { id: number };
  customer?: { id: string; name: string; phone: string | null; totalDue: number; customerCode?: string | null };
}

function CustomersReport() {
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-top-customers"],
    queryFn: async () => {
      const res = await apiFetch("/reports?type=top-customers");
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as CustomerRow[];
    },
  });
  const rows = data.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (c.customer?.name?.toLowerCase() ?? "").includes(q)
      || (c.customer?.phone ?? "").includes(q)
      || (c.customer?.customerCode ?? "").toLowerCase().includes(q);
  });

  // "Print All Customers": fetch every (filtered) customer's orders, then print.
  const [printAllData, setPrintAllData] = useState<{ customer: CustomerRow["customer"]; orders: ReportRow[] }[] | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    const after = () => setPrintingAll(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrintAllCustomers = async () => {
    setPreparing(true);
    try {
      const results = await Promise.all(rows.map(async (c) => {
        const cid = c.customer?.id ?? c.customerId;
        const res = await apiFetch(`/customers/${cid}/orders`);
        const json = await res.json();
        const orders = (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
        return { customer: c.customer, orders };
      }));
      setPrintAllData(results);
      setPrintingAll(true);
      setTimeout(() => window.print(), 200);
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="space-y-3">
      <div style={{ display: "flex", gap: "10px", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap" }}>
        <div style={{ position: "relative", width: "320px", maxWidth: "100%" }}>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, phone or customer ID..." className="pl-9" />
        </div>
        <button type="button" onClick={handlePrintAllCustomers} disabled={preparing || rows.length === 0}
          style={{ background: "var(--c-primary)", color: "white", border: "none", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: preparing || rows.length === 0 ? "not-allowed" : "pointer", opacity: preparing || rows.length === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Printer size={15} /> {preparing ? "Preparing…" : "Print All Customers"}
        </button>
      </div>
      <div className="rounded-md border overflow-hidden">
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
          <thead>
            <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
              {["Customer", "Phone", "Orders", "Due"].map((h, i) => (
                <th key={h} style={{ textAlign: i === 2 ? "center" : "left", padding: "10px 16px", fontSize: "11px", fontWeight: 700, color: "#64748b", letterSpacing: "0.05em", textTransform: "uppercase" }}>{h}</th>
              ))}
              <th aria-label="Expand" style={{ width: "44px" }} />
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>{Array.from({ length: 5 }).map((_, j) => <td key={j} style={{ padding: "10px 16px" }}><Skeleton className="h-5 w-full" /></td>)}</tr>
              ))
            ) : rows.length === 0 ? (
              <tr><td colSpan={5} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>No customers found</td></tr>
            ) : (
              rows.map((c) => {
                const cid = c.customer?.id ?? c.customerId;
                const isExpanded = expandedId === cid;
                const due = c.customer?.totalDue ?? 0;
                const dueNode = due > 0
                  ? <span style={{ color: "#dc2626", fontWeight: 600 }}>↑ {due.toFixed(3)}g</span>
                  : due < 0 ? <span style={{ color: "#2563aa", fontWeight: 600 }}>↓ {Math.abs(due).toFixed(3)}g</span>
                  : <span style={{ color: "#16a34a", fontWeight: 600 }}>✓ Clear</span>;
                return (
                  <React.Fragment key={cid}>
                    <tr
                      onClick={() => setExpandedId(isExpanded ? null : cid)}
                      style={{ cursor: "pointer", background: isExpanded ? "var(--ord-row-hover)" : "transparent", borderBottom: isExpanded ? "none" : "1px solid #eef2f7", borderLeft: isExpanded ? "3px solid var(--c-primary)" : "3px solid transparent" }}
                      onMouseOver={(e) => { if (!isExpanded) e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                      onMouseOut={(e) => { if (!isExpanded) e.currentTarget.style.background = "transparent"; }}
                    >
                      <td style={{ padding: "10px 16px", fontWeight: 500, color: "#0f172a" }}>
                        {c.customer?.name ?? "—"}{c.customer?.customerCode ? <span style={{ color: "#94a3b8", fontWeight: 400 }}> · ID {c.customer.customerCode}</span> : null}
                      </td>
                      <td style={{ padding: "10px 16px", color: "#475569" }}>
                        {c.customer?.phone || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span>}
                      </td>
                      <td style={{ padding: "10px 16px", textAlign: "center", color: "#475569" }}>{c._count?.id ?? 0}</td>
                      <td style={{ padding: "10px 16px" }}>{dueNode}</td>
                      <td style={{ padding: "10px 16px", textAlign: "center" }}>
                        <ChevronDown size={16} style={{ color: "#94a3b8", transition: "transform 0.2s ease", transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)" }} />
                      </td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={5} style={{ padding: 0 }}>
                          <div style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", borderLeft: "3px solid var(--c-primary)", padding: "12px 24px" }}>
                            <OrdersDrillTable url={`/customers/${cid}/orders`}
                              customer={{ name: c.customer?.name ?? "—", customerCode: c.customer?.customerCode, phone: c.customer?.phone, totalDue: c.customer?.totalDue }} />
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p style={{ color: "#94a3b8", fontSize: "12px", textAlign: "center" }}>Click a customer to view their order history</p>

      <PrintArea active={printingAll}>
        {printingAll && printAllData && (
          <>
            <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
            <h3 style={{ textAlign: "center", margin: "2px 0 16px", fontSize: "13px", color: "#000" }}>Full Customer &amp; Orders Report</h3>
            {printAllData.map((row, i) => (
              <CustomerOrdersPrintSection key={i}
                name={row.customer?.name ?? "—"} code={row.customer?.customerCode}
                phone={row.customer?.phone} totalDue={row.customer?.totalDue} orders={row.orders} />
            ))}
            <hr style={{ border: "none", borderTop: "1px solid #000", margin: "12px 0" }} />
            <p style={{ fontSize: "12px", color: "#000", margin: 0 }}>Total Customers: {printAllData.length}</p>
            <p style={{ marginTop: "4px", fontSize: "11px", textAlign: "right", color: "#000" }}>
              Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
          </>
        )}
      </PrintArea>
    </div>
  );
}

/* ─── Employees report (expandable drill-down) ───────────────────── */
interface EmployeeRow {
  employeeId: string | null;
  _count?: { id: number };
  employee?: { id: string; name: string; phone: string | null; role: string };
}

function EmployeesReport() {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-employees"],
    queryFn: async () => {
      const res = await apiFetch("/reports?type=employee");
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as EmployeeRow[];
    },
  });
  const rows = data.filter((r) => r.employee);

  // "Print All Employees": fetch every employee's orders, then print.
  const [printAllData, setPrintAllData] = useState<{ name: string; orders: ReportRow[] }[] | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    const after = () => setPrintingAll(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrintAllEmployees = async () => {
    setPreparing(true);
    try {
      const results = await Promise.all(rows.map(async (r) => {
        const res = await apiFetch(`/employees/${r.employee!.id}/orders`);
        const json = await res.json();
        const orders = (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
        return { name: r.employee!.name, orders };
      }));
      setPrintAllData(results);
      setPrintingAll(true);
      setTimeout(() => window.print(), 200);
    } finally {
      setPreparing(false);
    }
  };

  return (
    <div className="space-y-3">
      <div style={{ display: "flex", justifyContent: "flex-end" }}>
        <button type="button" onClick={handlePrintAllEmployees} disabled={preparing || rows.length === 0}
          style={{ background: "var(--c-primary)", color: "white", border: "none", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: preparing || rows.length === 0 ? "not-allowed" : "pointer", opacity: preparing || rows.length === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Printer size={15} /> {preparing ? "Preparing…" : "Print All Employees"}
        </button>
      </div>
      <div className="rounded-md border overflow-hidden">
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
        <thead>
          <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
            {["Employee Name", "Phone", "Orders Handled", "Status"].map((h, i) => (
              <th key={h} style={{ textAlign: i === 2 ? "center" : "left", padding: "10px 16px", fontSize: "11px", fontWeight: 700, color: "#64748b", letterSpacing: "0.05em", textTransform: "uppercase" }}>{h}</th>
            ))}
            <th aria-label="Expand" style={{ width: "44px" }} />
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            Array.from({ length: 4 }).map((_, i) => (
              <tr key={i}>{Array.from({ length: 5 }).map((_, j) => <td key={j} style={{ padding: "10px 16px" }}><Skeleton className="h-5 w-full" /></td>)}</tr>
            ))
          ) : rows.length === 0 ? (
            <tr><td colSpan={5} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>No employees found</td></tr>
          ) : (
            rows.map((r) => {
              const eid = r.employee!.id;
              const isExpanded = expandedId === eid;
              return (
                <React.Fragment key={eid}>
                  <tr
                    onClick={() => setExpandedId(isExpanded ? null : eid)}
                    style={{ cursor: "pointer", background: isExpanded ? "var(--ord-row-hover)" : "transparent", borderBottom: isExpanded ? "none" : "1px solid #eef2f7", borderLeft: isExpanded ? "3px solid var(--c-primary)" : "3px solid transparent" }}
                    onMouseOver={(e) => { if (!isExpanded) e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                    onMouseOut={(e) => { if (!isExpanded) e.currentTarget.style.background = "transparent"; }}
                  >
                    <td style={{ padding: "10px 16px", fontWeight: 500, color: "#0f172a" }}>{r.employee!.name}</td>
                    <td style={{ padding: "10px 16px", color: "#475569" }}>
                      {r.employee!.phone || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span>}
                    </td>
                    <td style={{ padding: "10px 16px", textAlign: "center", color: "#475569" }}>{r._count?.id ?? 0}</td>
                    <td style={{ padding: "10px 16px", color: "#475569", textTransform: "capitalize" }}>{r.employee!.role ?? "—"}</td>
                    <td style={{ padding: "10px 16px", textAlign: "center" }}>
                      <ChevronDown size={16} style={{ color: "#94a3b8", transition: "transform 0.2s ease", transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)" }} />
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr>
                      <td colSpan={5} style={{ padding: 0 }}>
                        <div style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0", borderLeft: "3px solid var(--c-primary)", padding: "12px 24px" }}>
                          <EmployeeOrdersTable url={`/employees/${eid}/orders`} employeeName={r.employee!.name} />
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })
          )}
        </tbody>
      </table>
      </div>

      <PrintArea active={printingAll}>
        {printingAll && printAllData && (
          <>
            <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
            <h3 style={{ textAlign: "center", margin: "2px 0 16px", fontSize: "13px", color: "#000" }}>Full Employee &amp; Orders Report</h3>
            {printAllData.map((e, i) => (
              <EmployeeOrdersPrintSection key={i} name={e.name} orders={e.orders} />
            ))}
            <hr style={{ border: "none", borderTop: "1px solid #000", margin: "12px 0" }} />
            <p style={{ fontSize: "12px", color: "#000", margin: 0 }}>Total Employees: {printAllData.length}</p>
            <p style={{ marginTop: "4px", fontSize: "11px", textAlign: "right", color: "#000" }}>
              Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
          </>
        )}
      </PrintArea>
    </div>
  );
}

/* ─── Due report (payment records + View → DuePaymentBill) ───────── */
interface DueOrderRow {
  id: string;
  tokenNo: number;
  billNo: string;
  customerName: string;
  customerCode: string | null;
  originalDue: number;
  totalPaid: number;
  currentBalance: number;
  lastPaymentDate: string | null;
  order: BillOrder;
}

/** "19.810g Shop owes": a due is never shown without its direction. */
function DueWithSide({ due }: { due: number }) {
  const { grams, label, side } = describeDue(due);
  return <>{grams}g {side === "clear" ? `✓ ${label}` : label}</>;
}

function DueReport() {
  const [filter, setFilter] = useState<"all" | "pending" | "cleared">("all");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<DueOrderRow | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  // Drives the hidden #print-area: 'timeline' = single timeline,
  // 'by-customer' = grouped-by-customer due report (the only Print-All).
  const [printMode, setPrintMode] = useState<"timeline" | "by-customer" | null>(null);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["reports-due-grouped", filter],
    queryFn: async () => {
      const res = await apiFetch(`/reports/due?filter=${filter}`);
      return ((await res.json()).data ?? []) as DueOrderRow[];
    },
  });

  const filtered = rows.filter((r) => {
    if (search.trim() && !r.customerName.toLowerCase().includes(search.trim().toLowerCase())) return false;
    const d = r.order.recDate ? new Date(r.order.recDate) : null;
    if (from && d && d < new Date(from)) return false;
    if (to && d && d > new Date(`${to}T23:59:59.999`)) return false;
    return true;
  });

  const th: React.CSSProperties = { background: "#f8fafc", color: "#64748b", fontSize: "11px", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "left", padding: "10px 14px" };
  const td: React.CSSProperties = { padding: "10px 14px", fontSize: "12px", color: "#334155", whiteSpace: "nowrap" };

  const openTimeline = (r: DueOrderRow) => { setSelected(r); setTimelineOpen(true); };

  const filterLabel = filter === "pending" ? "Due Pending" : filter === "cleared" ? "Due Cleared" : "All Orders";
  const handlePrintTimeline = () => { setPrintMode("timeline"); setTimeout(() => window.print(), 120); };
  const handlePrintByCustomer = () => { setPrintMode("by-customer"); setTimeout(() => window.print(), 120); };

  // Group the filtered due rows by customer for the grouped print-out.
  const dueByCustomer = (() => {
    const map = new Map<string, { name: string; code: string | null; rows: DueOrderRow[] }>();
    for (const r of filtered) {
      const key = `${r.customerName}|${r.customerCode ?? ""}`;
      if (!map.has(key)) map.set(key, { name: r.customerName, code: r.customerCode, rows: [] });
      map.get(key)!.rows.push(r);
    }
    return [...map.values()];
  })();
  // Two totals: gold owed by customers and gold owed by the shop must not cancel out.
  const customersOwe = filtered.reduce((s, r) => s + Math.max(0, r.currentBalance), 0);
  const shopOwes = filtered.reduce((s, r) => s + Math.max(0, -r.currentBalance), 0);

  // Clear print-area after printing (avoids collision with other print-areas).
  useEffect(() => {
    const after = () => setPrintMode(null);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  return (
    <div className="space-y-4">
      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <span style={{ fontSize: "13px", color: "#475569", fontWeight: 500 }}>Show:</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as "all" | "pending" | "cleared")}
            style={{ height: "36px", borderRadius: "6px", border: "1px solid #e2e8f0", padding: "0 12px", fontSize: "13px", color: "#0f172a", background: "white", cursor: "pointer" }}>
            <option value="all">All Orders</option>
            <option value="pending">Due Pending</option>
            <option value="cleared">Due Cleared</option>
          </select>
        </div>
        <div style={{ position: "relative", width: "260px" }}>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by customer name..." className="pl-9" />
        </div>
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="w-40" />
        <span style={{ color: "#94a3b8" }}>–</span>
        <Input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="w-40" />
        <button type="button" onClick={handlePrintByCustomer} disabled={filtered.length === 0}
          style={{ marginLeft: "auto", background: "var(--c-primary)", color: "white", border: "none", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: filtered.length === 0 ? "not-allowed" : "pointer", opacity: filtered.length === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Printer size={15} /> Print All Due Records
        </button>
      </div>

      <div className="rounded-md border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
              {["Bill No", "Token", "Customer", "Original Due", "Current Balance", "Status", "Actions"].map((h) => <th key={h} style={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>{Array.from({ length: 7 }).map((_, j) => <td key={j} style={{ padding: "10px 14px" }}><Skeleton className="h-5 w-full" /></td>)}</tr>
              ))
            ) : filtered.length === 0 ? (
              <tr><td colSpan={7} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>No orders with due</td></tr>
            ) : (
              filtered.map((r) => {
                const due = describeDue(r.currentBalance);
                const cleared = due.side === "clear";
                return (
                  <tr key={r.id} onClick={() => openTimeline(r)}
                    style={{ borderBottom: "1px solid #eef2f7", cursor: "pointer" }}
                    onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
                    onMouseOut={(e) => (e.currentTarget.style.background = "transparent")}>
                    <td style={{ ...td, color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace" }}>{r.billNo}</td>
                    <td style={{ ...td, color: "#B8860B", fontWeight: 700 }}>{r.tokenNo}</td>
                    <td style={{ ...td, color: "#0f172a", fontWeight: 500 }}>{r.customerName}{r.customerCode ? ` (ID ${r.customerCode})` : ""}</td>
                    <td style={td}><DueWithSide due={r.originalDue} /></td>
                    <td style={{ ...td, color: due.color, fontWeight: 700 }}><DueWithSide due={r.currentBalance} /></td>
                    <td style={td}>
                      <span style={{ background: cleared ? "#dcfce7" : "#fef3c7", color: cleared ? "#14532d" : "#92400e", fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "20px" }}>
                        {cleared ? "Cleared" : "Pending"}
                      </span>
                    </td>
                    <td style={td} onClick={(e) => e.stopPropagation()}>
                      <button type="button" onClick={() => openTimeline(r)}
                        style={{ background: "white", border: "1px solid #e2e8f0", color: "var(--c-primary)", borderRadius: "4px", padding: "4px 10px", fontSize: "11px", fontWeight: 500, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <Eye size={14} /> View Timeline
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Timeline modal */}
      <Dialog open={timelineOpen} onOpenChange={setTimelineOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Due Timeline — Bill {selected?.billNo} (Token {selected?.tokenNo})</DialogTitle>
          </DialogHeader>
          {selected && (() => {
            const { original, steps, returnedAtDelivery } = dueTimeline(selected.order);
            return (
              <div>
                <p style={{ fontSize: "13px", color: "#475569", margin: "0 0 4px 0" }}>Customer: <strong>{selected.customerName}</strong></p>
                <div style={{ borderTop: "1px dashed #e2e8f0", margin: "10px 0" }} />
                <p style={{ fontSize: "13px", margin: "0 0 16px 0" }}>
                  <span style={{ color: "#64748b" }}>Original Due: </span>
                  <strong style={{ color: "#0f172a" }}><DueWithSide due={original} /></strong>
                </p>
                {steps.length === 0 ? (
                  <p style={{ textAlign: "center", color: "#94a3b8", fontSize: "13px", padding: "12px 0" }}>
                    {returnedAtDelivery ? "✓ Gold returned to the customer at delivery" : "No payments recorded yet"}
                  </p>
                ) : (
                  <div style={{ position: "relative", paddingLeft: "20px" }}>
                    {/* vertical line */}
                    <div style={{ position: "absolute", left: "5px", top: "6px", bottom: "6px", width: "2px", background: "#e2e8f0" }} />
                    {steps.map((p, i) => {
                      const cleared = describeDue(p.due).side === "clear";
                      return (
                        <div key={i} style={{ position: "relative", marginBottom: i < steps.length - 1 ? "16px" : 0 }}>
                          <div style={{ position: "absolute", left: "-19px", top: "3px", width: "10px", height: "10px", borderRadius: "50%", background: cleared ? "#16a34a" : "var(--c-primary)", border: "2px solid #fff", boxShadow: "0 0 0 1px #cbd5e1" }} />
                          <p style={{ color: "#475569", fontSize: "12px", margin: 0 }}>
                            {formatDate(p.paidAt)}, {new Date(p.paidAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                          </p>
                          <p style={{ margin: "2px 0 0 0", fontSize: "13px" }}>
                            <span style={{ color: "#64748b" }}>{p.byShop ? "Returned by shop: " : "Paid: "}</span>
                            <span style={{ color: "#16a34a", fontWeight: 600 }}>{p.amountPaid.toFixed(3)}g</span>
                          </p>
                          <p style={{ margin: "2px 0 0 0", fontSize: "13px" }}>
                            <span style={{ color: "#64748b" }}>Remaining: </span>
                            <span style={{ color: describeDue(p.due).color, fontWeight: 600 }}><DueWithSide due={p.due} /></span>
                          </p>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()}
          <div style={{ borderTop: "1px solid #e2e8f0", marginTop: "16px", paddingTop: "12px", display: "flex", justifyContent: "flex-end", gap: "8px" }}>
            <button type="button" onClick={handlePrintTimeline}
              style={{ background: "var(--c-primary)", color: "white", border: "none", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
              <Printer size={15} /> Print
            </button>
            <button type="button" onClick={() => setTimelineOpen(false)}
              style={{ background: "white", color: "#475569", border: "1px solid #e2e8f0", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: "pointer" }}>
              Close
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Hidden print source — revealed by @media print rules in globals.css */}
      <PrintArea active={printMode !== null}>
        {printMode === "timeline" && selected && (() => {
          const { original, steps, returnedAtDelivery } = dueTimeline(selected.order);
          return (
            <div style={{ color: "#000", padding: "20px" }}>
              <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px" }}>{SHOP_NAME}</h2>
              <h3 style={{ textAlign: "center", fontSize: "14px", margin: "4px 0 0" }}>
                Due Timeline — Bill {selected.billNo} (Token {selected.tokenNo})
              </h3>
              <p style={{ fontSize: "12px", color: "#666", margin: "8px 0 0" }}>
                Customer: {selected.customerName}{selected.customerCode ? ` (ID ${selected.customerCode})` : ""}
              </p>
              <hr style={{ margin: "12px 0", border: "none", borderTop: "1px solid #999" }} />
              <p style={{ margin: 0, fontSize: "13px" }}><strong>Original Due:</strong> <DueWithSide due={original} /></p>
              <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "12px" }}>
                <thead>
                  <tr style={{ borderBottom: "2px solid #000" }}>
                    <th style={{ textAlign: "left", padding: "6px", fontSize: "12px" }}>Date</th>
                    <th style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>Amount</th>
                    <th style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {steps.map((p, i) => {
                    return (
                      <tr key={i} style={{ borderBottom: "1px solid #ccc" }}>
                        <td style={{ padding: "6px", fontSize: "12px" }}>
                          {new Date(p.paidAt).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>{p.byShop ? "Returned by shop" : "Paid"} {p.amountPaid.toFixed(3)}g</td>
                        <td style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>
                          <DueWithSide due={p.due} />
                        </td>
                      </tr>
                    );
                  })}
                  {steps.length === 0 && (
                    <tr><td colSpan={3} style={{ padding: "10px 6px", fontSize: "12px", textAlign: "center" }}>
                      {returnedAtDelivery ? "✓ Gold returned to the customer at delivery" : "No payments recorded yet"}
                    </td></tr>
                  )}
                </tbody>
              </table>
              <p style={{ marginTop: "16px", fontSize: "11px", textAlign: "right" }}>
                Printed on {new Date().toLocaleDateString("en-IN")}
              </p>
            </div>
          );
        })()}

        {printMode === "by-customer" && (
          <div style={{ color: "#000", padding: "20px" }}>
            <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px" }}>{SHOP_NAME} — Due Report</h2>
            <p style={{ textAlign: "center", fontSize: "12px", color: "#666", margin: "4px 0 16px" }}>
              Filter: {filterLabel} · Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
            {dueByCustomer.map((cust, ci) => (
              <div key={ci} className="customer-print-section" style={{ marginBottom: "18px" }}>
                <strong style={{ fontSize: "13px" }}>{cust.name}{cust.code ? ` · ID ${cust.code}` : ""}</strong>
                <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "4px" }}>
                  <thead>
                    <tr style={{ borderBottom: "2px solid #000" }}>
                      <th style={{ textAlign: "left", padding: "5px 7px", fontSize: "11px" }}>Bill No</th>
                      <th style={{ textAlign: "left", padding: "5px 7px", fontSize: "11px" }}>Token</th>
                      <th style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}>Original Due</th>
                      <th style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}>Current Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cust.rows.map((r) => (
                      <tr key={r.id} style={{ borderBottom: "1px solid #ccc" }}>
                        <td style={{ padding: "5px 7px", fontSize: "11px" }}>{r.billNo}</td>
                        <td style={{ padding: "5px 7px", fontSize: "11px" }}>{r.tokenNo}</td>
                        <td style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}><DueWithSide due={r.originalDue} /></td>
                        <td style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}><DueWithSide due={r.currentBalance} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            <hr style={{ border: "none", borderTop: "1px solid #000", margin: "12px 0" }} />
            <p style={{ fontSize: "12px", fontWeight: 700, margin: 0 }}>
              Customers owe: {customersOwe.toFixed(3)}g · Shop owes: {shopOwes.toFixed(3)}g
            </p>
            <p style={{ marginTop: "4px", fontSize: "11px", textAlign: "right" }}>
              Total customers: {dueByCustomer.length} · Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
          </div>
        )}
      </PrintArea>
    </div>
  );
}

/* ─── Delivery Report (by expected-delivery date) ────────────────── */
const toYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

type DeliveryStatus = "overdue" | "delivered" | "pending";
function deliveryStatusOf(o: ReportRow): DeliveryStatus {
  if (o.status === "delivered") return "delivered";
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const ed = o.expectedDelivery ? new Date(o.expectedDelivery) : null;
  if (ed && ed < startToday) return "overdue";
  return "pending";
}
const deliveryBadge: Record<DeliveryStatus, { bg: string; color: string; label: string }> = {
  overdue:   { bg: "#fee2e2", color: "#991b1b", label: "Overdue" },
  delivered: { bg: "#dcfce7", color: "#14532d", label: "Delivered" },
  pending:   { bg: "#fef3c7", color: "#92400e", label: "Pending" },
};

function DeliveryReport() {
  const today = new Date();
  const [from, setFrom] = useState(toYmd(today));
  const [to, setTo] = useState(toYmd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7)));
  const [overdueMode, setOverdueMode] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-delivery", overdueMode, from, to],
    queryFn: async () => {
      const url = overdueMode
        ? "/reports/delivery?overdue=true"
        : `/reports/delivery?from=${from}&to=${to}`;
      const res = await apiFetch(url);
      if (!res.ok) return [] as ReportRow[];
      return ((await res.json()).data ?? []) as ReportRow[];
    },
  });

  const setRange = (f: Date, t: Date) => { setOverdueMode(false); setFrom(toYmd(f)); setTo(toYmd(t)); };
  const quickToday = () => { const d = new Date(); setRange(d, d); };
  const quickTomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); setRange(d, d); };
  const quickWeek = () => { const d = new Date(); setRange(d, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6)); };
  const quickOverdue = () => setOverdueMode(true);

  const counts = useMemo(() => {
    let delivered = 0, pending = 0, overdue = 0;
    for (const o of data) {
      const s = deliveryStatusOf(o);
      if (s === "delivered") delivered++; else if (s === "overdue") overdue++; else pending++;
    }
    return { total: data.length, delivered, pending, overdue };
  }, [data]);

  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };

  const th: React.CSSProperties = { background: "#f8fafc", color: "#64748b", fontSize: "11px", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "left", padding: "10px 14px", whiteSpace: "nowrap" };
  const td: React.CSSProperties = { padding: "10px 14px", fontSize: "12px", color: "#334155", whiteSpace: "nowrap" };

  const headers = ["Bill No", "Token", "Customer", "Mobile", "Area", "Model", "Weight", "Expected Delivery", "Status", "Employee"];
  const periodLabel = overdueMode ? "Overdue (past due, not delivered)" : `${from} – ${to}`;

  const quickBtn = (label: string, onClick: () => void, active = false): React.ReactNode => (
    <button type="button" onClick={onClick}
      style={{
        padding: "7px 14px", fontSize: "12px", fontWeight: 600, cursor: "pointer",
        borderRadius: "6px", border: "1px solid", borderColor: active ? "var(--c-primary)" : "#e2e8f0",
        background: active ? "var(--c-primary)" : "white", color: active ? "white" : "#475569",
      }}>
      {label}
    </button>
  );

  return (
    <div className="space-y-3">
      {/* Date pickers + quick filters */}
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <label style={{ fontSize: "12px", color: "#475569", fontWeight: 500 }}>Delivery From</label>
        <Input type="date" value={from} disabled={overdueMode}
          onChange={(e) => { setOverdueMode(false); setFrom(e.target.value); }} className="w-40" />
        <span style={{ color: "#94a3b8" }}>–</span>
        <label style={{ fontSize: "12px", color: "#475569", fontWeight: 500 }}>To</label>
        <Input type="date" value={to} disabled={overdueMode}
          onChange={(e) => { setOverdueMode(false); setTo(e.target.value); }} className="w-40" />
        <button type="button" onClick={handlePrint} disabled={isLoading || data.length === 0}
          style={{ marginLeft: "auto", background: "white", border: "1px solid var(--c-primary)", color: "var(--c-primary)", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: isLoading || data.length === 0 ? "not-allowed" : "pointer", opacity: isLoading || data.length === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Printer size={15} /> Print Delivery Report
        </button>
      </div>
      <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
        {quickBtn("Today", quickToday)}
        {quickBtn("Tomorrow", quickTomorrow)}
        {quickBtn("This Week", quickWeek)}
        {quickBtn("Overdue", quickOverdue, overdueMode)}
      </div>

      {/* Summary */}
      <p style={{ fontSize: "12px", color: "#475569" }}>
        Total: <strong>{counts.total}</strong> orders &nbsp;|&nbsp; Delivered: <strong>{counts.delivered}</strong>
        &nbsp;|&nbsp; Pending: <strong>{counts.pending}</strong> &nbsp;|&nbsp; Overdue: <strong style={{ color: "#dc2626" }}>{counts.overdue}</strong>
      </p>

      <div className="rounded-md border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr style={{ borderBottom: "1px solid #e2e8f0" }}>
              {headers.map((h) => <th key={h} style={th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>{Array.from({ length: headers.length }).map((_, j) => <td key={j} style={{ padding: "10px 14px" }}><Skeleton className="h-5 w-full" /></td>)}</tr>
              ))
            ) : data.length === 0 ? (
              <tr><td colSpan={headers.length} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>No orders for this delivery period</td></tr>
            ) : (
              data.map((o) => {
                const s = deliveryBadge[deliveryStatusOf(o)];
                return (
                  <tr key={o.id} style={{ borderBottom: "1px solid #eef2f7" }}>
                    <td style={{ ...td, color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace" }}>{o.billNo}</td>
                    <td style={{ ...td, color: "#B8860B", fontWeight: 700 }}>{o.tokenNo}</td>
                    <td style={{ ...td, color: "#0f172a", fontWeight: 500 }}>{o.customer?.name ?? "—"}</td>
                    <td style={td}>{o.customer?.phone || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span>}</td>
                    <td style={td}>{o.customer?.city ?? "—"}</td>
                    <td style={td}>{o.model?.name ?? "—"}</td>
                    <td style={td}>{o.phoneOrder || !o.weight ? "—" : `${formatMeasuredWeight(o.weight)}g`}</td>
                    <td style={td}>{o.expectedDelivery ? formatDate(o.expectedDelivery) : "—"}</td>
                    <td style={td}>
                      <span style={{ background: s.bg, color: s.color, fontSize: "10px", fontWeight: 700, padding: "2px 8px", borderRadius: "20px", whiteSpace: "nowrap" }}>{s.label}</span>
                    </td>
                    <td style={td}>{o.employee?.name ?? "—"}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Print source — compact, portrait */}
      <PrintArea active={printing}>
        {printing && (
          <div style={{ color: "#000" }}>
            <div style={{ fontSize: "10px", color: "#475569", borderBottom: "1px solid #e2e8f0", marginBottom: "6px", paddingBottom: "4px" }}>
              Delivery Report&nbsp;&nbsp;|&nbsp;&nbsp;{periodLabel}&nbsp;&nbsp;|&nbsp;&nbsp;Generated: {new Date().toLocaleDateString("en-IN")}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: "1.5px solid #000" }}>
                  {headers.map((h) => <th key={h} style={{ textAlign: "left", padding: "4px 6px", fontSize: "10px", fontWeight: 700 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.map((o) => (
                  <tr key={o.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.billNo}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.tokenNo}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.customer?.name ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.customer?.phone ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.customer?.city ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.model?.name ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.phoneOrder || !o.weight ? "—" : `${formatMeasuredWeight(o.weight)}g`}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.expectedDelivery ? formatDate(o.expectedDelivery) : "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{deliveryBadge[deliveryStatusOf(o)].label}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.employee?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: "8px", fontSize: "10px", fontWeight: 600 }}>
              Total: {counts.total} orders&nbsp;&nbsp;|&nbsp;&nbsp;Delivered: {counts.delivered}&nbsp;&nbsp;|&nbsp;&nbsp;Pending: {counts.pending}&nbsp;&nbsp;|&nbsp;&nbsp;Overdue: {counts.overdue}
            </p>
          </div>
        )}
      </PrintArea>
    </div>
  );
}

export default function ReportsPage() {
  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <FileText className="h-6 w-6 text-[var(--c-primary)]" /> Reports
        </h2>
        <p className="text-muted-foreground text-sm mt-1">Order records by stage — view &amp; print bills</p>
      </div>

      <Tabs defaultValue="receiving-pending">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="receiving-pending"><Inbox className="mr-1 h-3 w-3" />Receiving &amp; Pending</TabsTrigger>
          <TabsTrigger value="processing"><Cog className="mr-1 h-3 w-3" />Processing</TabsTrigger>
          <TabsTrigger value="completed"><CheckCircle className="mr-1 h-3 w-3" />Completed</TabsTrigger>
          <TabsTrigger value="delivery"><Truck className="mr-1 h-3 w-3" />Delivery</TabsTrigger>
          <TabsTrigger value="delivery-report"><CalendarDays className="mr-1 h-3 w-3" />Delivery Report</TabsTrigger>
          <TabsTrigger value="due"><IndianRupee className="mr-1 h-3 w-3" />Due</TabsTrigger>
          <TabsTrigger value="customers"><Users className="mr-1 h-3 w-3" />Customers</TabsTrigger>
          <TabsTrigger value="employees"><Package className="mr-1 h-3 w-3" />Employees</TabsTrigger>
        </TabsList>

        <TabsContent value="receiving-pending"><ReceivingPendingReport /></TabsContent>
        <TabsContent value="processing"><StatusReportTab status="processing" emptyText="No processing orders" tabName="Processing" /></TabsContent>
        <TabsContent value="completed"><StatusReportTab status="completed" emptyText="No completed orders" tabName="Completed" /></TabsContent>
        <TabsContent value="delivery"><StatusReportTab status="delivered" emptyText="No delivered orders" tabName="Delivery" /></TabsContent>
        <TabsContent value="delivery-report"><DeliveryReport /></TabsContent>
        <TabsContent value="due"><DueReport /></TabsContent>
        <TabsContent value="customers"><CustomersReport /></TabsContent>
        <TabsContent value="employees"><EmployeesReport /></TabsContent>
      </Tabs>
    </div>
  );
}
