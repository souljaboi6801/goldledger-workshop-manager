"use client";

export const dynamic = "force-dynamic";

import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileText, Download, TrendingUp, Users, Package, Truck, ChevronDown, Search, Eye, Printer, Pencil, Loader2 } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable } from "@/components/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";
import { ColumnDef } from "@tanstack/react-table";

/* Order report row mirrors the real Prisma Order fields (FIX 2). */
interface ReportOrder {
  id: string;
  tokenNo: number;
  customer?: { name: string; phone: string } | null;
  model?: { name: string } | null;
  employee?: { name: string } | null;
  fineness: number;
  weight: number;
  makingCharges: number;
  orderBalance: number;
  wastage: number;
  status: string;
  recDate: string | null;
  createdAt: string | null;
}

/* Soft due badge: red = customer owes, blue = shop owes, green = clear. */
function DueBadge({ value }: { value: number }) {
  if (value > 0) return <span style={{ color: "#dc2626", fontWeight: 600 }}>↑ {value.toFixed(3)}g</span>;
  if (value < 0) return <span style={{ color: "#2563aa", fontWeight: 600 }}>↓ {Math.abs(value).toFixed(3)}g</span>;
  return <span style={{ color: "#16a34a", fontWeight: 600 }}>✓ Clear</span>;
}

function exportToCSV(data: Record<string, unknown>[], filename: string) {
  if (!data.length) return;
  const headers = Object.keys(data[0]);
  const csv = [
    headers.join(","),
    ...data.map((row) =>
      headers.map((h) => JSON.stringify(row[h] ?? "")).join(",")
    ),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ─── Customers report row + expandable order history (FIX 4) ─────── */
interface CustomerRow {
  customerId: string;
  _count?: { id: number };
  customer?: { id: string; name: string; phone: string; totalDue: number };
}

interface CustomerOrder {
  id: string;
  tokenNo: number;
  billNo: string;
  recDate: string | null;
  weight: number;
  finalWeight: number;
  finishedWeight: number | null;
  totalWeight: number | null;
  wastage: number;
  makingCharges: number;
  balance: number;
  seal: string | null;
  length: number;
  lengthUnit: string | null;
  status: string;
  model: { name: string } | null;
  employee: { name: string } | null;
  customer: { name: string; phone: string; city: string | null } | null;
}

function billTime(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
}

const orderBadge: Record<string, { bg: string; color: string; label: string }> = {
  receiving:  { bg: "#dbeafe", color: "#1e40af", label: "Receiving" },
  pending:    { bg: "#fef3c7", color: "#92400e", label: "Pending" },
  processing: { bg: "#ede9fe", color: "#5b21b6", label: "Processing" },
  completed:  { bg: "#dcfce7", color: "#14532d", label: "Completed" },
  delivered:  { bg: "#f1f5f9", color: "#475569", label: "Delivered" },
  delivery:   { bg: "#fef9c3", color: "#854d0e", label: "Delivery" },
  due:        { bg: "#fee2e2", color: "#991b1b", label: "Due" },
  rework:     { bg: "#fee2e2", color: "#991b1b", label: "Rework" },
};

function MiniStatus({ status }: { status: string }) {
  const s = orderBadge[status] ?? { bg: "#f1f5f9", color: "#475569", label: status };
  return (
    <span style={{
      background: s.bg, color: s.color, fontSize: "10px", fontWeight: 700,
      padding: "2px 8px", borderRadius: "20px", whiteSpace: "nowrap",
    }}>{s.label}</span>
  );
}

/* ─── Bill (View / Print / PDF) ──────────────────────────────────── */
function BillRow({ label, value, valueColor, valueWeight = 600 }: {
  label: string; value: string; valueColor?: string; valueWeight?: number;
}) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "2px 0" }}>
      <span style={{ color: "#64748b", fontSize: "12px" }}>{label}</span>
      <span style={{ color: valueColor ?? "#0f172a", fontSize: "12px", fontWeight: valueWeight, textAlign: "right" }}>{value}</span>
    </div>
  );
}

function BillContent({ order }: { order: CustomerOrder }) {
  const bal = order.balance ?? 0;
  const balColor = bal > 0 ? "#dc2626" : bal < 0 ? "#2563aa" : "#16a34a";
  const finished = order.finishedWeight ?? 0;
  const wastage = order.wastage ?? 0;
  const total = order.totalWeight ?? finished + wastage;
  const statusLabel = orderBadge[order.status]?.label ?? order.status;
  const divider = <div style={{ borderTop: "1px dashed #e2e8f0", margin: "12px 0" }} />;
  const section = (t: string) => (
    <p style={{
      margin: "0 0 6px 0", fontSize: "11px", fontWeight: 700,
      letterSpacing: "0.08em", color: "#1e3a5f", textTransform: "uppercase",
    }}>{t}</p>
  );

  return (
    <div style={{
      fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace",
      background: "#ffffff", padding: "20px", color: "#0f172a",
    }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: "18px", fontWeight: 700, color: "#1e3a5f", letterSpacing: "0.04em" }}>
          PERUMAL JEWELLERY
        </div>
        <div style={{ fontSize: "12px", color: "#64748b" }}>Gold &amp; Diamond Jewellers</div>
      </div>
      {divider}
      <BillRow label="Token No" value={String(order.tokenNo).padStart(3, "0")} />
      <BillRow label="Bill" value={order.billNo} />
      <BillRow label="Date" value={formatDate(order.recDate)} />
      <BillRow label="Time" value={billTime(order.recDate)} />
      {divider}
      {section("Customer")}
      <BillRow label="Name" value={order.customer?.name ?? "—"} />
      <BillRow label="Phone" value={order.customer?.phone ?? "—"} />
      <BillRow label="Area" value={order.customer?.city ?? "—"} />
      {divider}
      {section("Order Details")}
      <BillRow label="Model" value={order.model?.name ?? "—"} />
      <BillRow label="Seal" value={order.seal ?? "—"} />
      <BillRow label="Length" value={order.length ? `${order.length} ${order.lengthUnit ?? ""}`.trim() : "—"} />
      <BillRow label="Employee" value={order.employee?.name ?? "—"} />
      {divider}
      {section("Weight Details")}
      <BillRow label="Weight Given" value={`${(order.weight ?? 0).toFixed(3)} g`} />
      <BillRow label="Final Weight" value={`${(order.finalWeight ?? 0).toFixed(3)} g`} />
      <BillRow label="Finished Weight" value={`${finished.toFixed(3)} g`} />
      <BillRow label="Wastage" value={`${wastage.toFixed(3)} g`} />
      <BillRow label="Total Weight" value={`${total.toFixed(3)} g`} />
      {divider}
      <BillRow
        label="Balance"
        value={`${Math.abs(bal).toFixed(3)} g`}
        valueColor={balColor}
        valueWeight={700}
      />
      <BillRow label="Making Charges" value={formatCurrency(order.makingCharges ?? 0)} />
      <BillRow label="Status" value={`${order.status === "completed" ? "✓ " : ""}${statusLabel}`} />
      {divider}
      <p style={{ textAlign: "center", color: "#94a3b8", fontSize: "11px", marginTop: "16px", marginBottom: 0 }}>
        Thank you for choosing<br />Perumal Jewellery!
      </p>
    </div>
  );
}

async function generateBillPDF(order: CustomerOrder) {
  const billElement = document.getElementById("bill-content");
  if (!billElement) return;

  try {
    // jspdf v4 exposes the constructor as a *named* export (its default export
    // is a namespace object), so destructure { jsPDF } not { default }.
    const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
      import("jspdf"),
      import("html2canvas"),
    ]);

    const canvas = await html2canvas(billElement, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
    });

    const imgData = canvas.toDataURL("image/png");
    const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a5" });

    const pdfWidth = pdf.internal.pageSize.getWidth();
    const pdfHeight = (canvas.height * pdfWidth) / canvas.width;

    pdf.addImage(imgData, "PNG", 0, 0, pdfWidth, pdfHeight);

    const safeName = (order.customer?.name ?? "customer").replace(/\s+/g, "_");
    pdf.save(`Bill_Token${order.tokenNo}_${safeName}.pdf`);
  } catch (error) {
    console.error("PDF generation error:", error);
    // Fallback to print
    window.print();
  }
}

function CustomerOrdersTable({ customerId }: { customerId: string }) {
  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["customer-orders", customerId],
    queryFn: async () => {
      const res = await fetch(`/api/customers/${customerId}/orders`);
      if (!res.ok) throw new Error("Failed to load orders");
      const json = await res.json();
      return (Array.isArray(json) ? json : json.data ?? []) as CustomerOrder[];
    },
  });

  const [billModalOpen, setBillModalOpen] = useState(false);
  const [selectedOrder, setSelectedOrder] = useState<CustomerOrder | null>(null);

  const handleViewBill = (order: CustomerOrder) => {
    setSelectedOrder(order);
    setBillModalOpen(true);
  };

  const handleDownload = (order: CustomerOrder) => {
    // Set the order so the hidden #bill-content renders it, then snapshot to PDF.
    setSelectedOrder(order);
    setTimeout(() => generateBillPDF(order), 100);
  };

  if (isLoading) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-full" />
        ))}
      </div>
    );
  }

  if (!orders.length) {
    return (
      <p style={{ textAlign: "center", color: "#94a3b8", fontSize: "12px", padding: "12px 0", margin: 0 }}>
        No orders found
      </p>
    );
  }

  const th: React.CSSProperties = {
    background: "#e8f4fd", color: "#2d6a9f", fontSize: "10px", fontWeight: 700,
    letterSpacing: "0.05em", textTransform: "uppercase", textAlign: "left",
    padding: "6px 10px", whiteSpace: "nowrap", position: "sticky", top: 0,
  };
  const td: React.CSSProperties = {
    padding: "6px 10px", fontSize: "12px", color: "#334155",
    borderBottom: "1px solid #eef2f7", whiteSpace: "nowrap",
  };
  const viewBtn: React.CSSProperties = {
    background: "white", border: "1px solid #e2e8f0", color: "#2d6a9f",
    borderRadius: "4px", padding: "4px 10px", fontSize: "11px", fontWeight: 500,
    cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px",
  };
  const dlBtn: React.CSSProperties = {
    background: "#2d6a9f", border: "none", color: "white",
    borderRadius: "4px", padding: "4px 10px", fontSize: "11px", fontWeight: 500,
    cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px",
  };

  return (
    <>
      <div style={{ maxHeight: "200px", overflowY: "auto", borderRadius: "6px", border: "1px solid #e2e8f0", background: "white" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              {["Token", "Date", "Model", "Weight", "Status", "Actions"].map((h) => (
                <th key={h} style={h === "Actions" ? { ...th, minWidth: "140px" } : th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td style={{ ...td, color: "#c8960c", fontWeight: 700 }}>{o.tokenNo}</td>
                <td style={td}>{formatDate(o.recDate)}</td>
                <td style={td}>{o.model?.name ?? "—"}</td>
                <td style={td}>{o.weight?.toFixed(3) ?? "0.000"}</td>
                <td style={td}><MiniStatus status={o.status} /></td>
                <td style={{ ...td, minWidth: "140px" }}>
                  <div style={{ display: "flex", gap: "6px" }}>
                    <button
                      type="button"
                      onClick={() => handleViewBill(o)}
                      style={viewBtn}
                      onMouseOver={(e) => (e.currentTarget.style.background = "#e8f4fd")}
                      onMouseOut={(e) => (e.currentTarget.style.background = "white")}
                    >
                      <Eye size={14} /> View
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDownload(o)}
                      style={dlBtn}
                      onMouseOver={(e) => (e.currentTarget.style.background = "#1e4f7a")}
                      onMouseOut={(e) => (e.currentTarget.style.background = "#2d6a9f")}
                    >
                      <Download size={14} /> Download
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Off-screen source used by html2canvas (PDF) and the print stylesheet */}
      {selectedOrder && (
        <div aria-hidden style={{ position: "fixed", left: "-9999px", top: 0 }}>
          <div id="bill-content" style={{ width: "440px", background: "#ffffff" }}>
            <BillContent order={selectedOrder} />
          </div>
        </div>
      )}

      {/* View Bill modal */}
      <Dialog open={billModalOpen} onOpenChange={setBillModalOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Order Bill</DialogTitle>
          </DialogHeader>
          <div style={{ maxHeight: "70vh", overflowY: "auto" }}>
            {selectedOrder && (
              <div style={{ border: "1px solid #e2e8f0", borderRadius: "8px" }}>
                <BillContent order={selectedOrder} />
              </div>
            )}
          </div>
          <DialogFooter>
            <div style={{ display: "flex", gap: "8px", width: "100%", alignItems: "center" }}>
              <button
                type="button"
                onClick={() => setBillModalOpen(false)}
                style={{
                  background: "white", color: "#475569", border: "1px solid #e2e8f0",
                  height: "36px", padding: "0 16px", borderRadius: "6px",
                  fontSize: "13px", fontWeight: 500, cursor: "pointer",
                }}
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={{
                  marginLeft: "auto",
                  background: "white", color: "#2d6a9f", border: "1px solid #2d6a9f",
                  height: "36px", padding: "0 16px", borderRadius: "6px",
                  fontSize: "13px", fontWeight: 500, cursor: "pointer",
                  display: "inline-flex", alignItems: "center", gap: "6px",
                }}
              >
                <Printer size={14} /> Print
              </button>
              <button
                type="button"
                onClick={() => selectedOrder && generateBillPDF(selectedOrder)}
                style={{
                  background: "#2d6a9f", color: "white", border: "none",
                  height: "36px", padding: "0 18px", borderRadius: "6px",
                  fontSize: "13px", fontWeight: 600, cursor: "pointer",
                  display: "inline-flex", alignItems: "center", gap: "6px",
                }}
                onMouseOver={(e) => (e.currentTarget.style.background = "#1e4f7a")}
                onMouseOut={(e) => (e.currentTarget.style.background = "#2d6a9f")}
              >
                <Download size={14} /> Download PDF
              </button>
            </div>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ─── Orders report table with inline Edit dialog (FIX 8) ─────────── */
const EDIT_STATUSES = ["receiving", "pending", "processing", "completed", "delivered"];

function OrdersReportTable({ orders, isLoading }: { orders: ReportOrder[]; isLoading: boolean }) {
  const qc = useQueryClient();
  const [editOrder, setEditOrder] = useState<ReportOrder | null>(null);
  const [status, setStatus] = useState("pending");
  const [weight, setWeight] = useState("0");
  const [wastage, setWastage] = useState("0");
  const [makingCharges, setMakingCharges] = useState("0");

  const openEdit = (o: ReportOrder) => {
    setEditOrder(o);
    setStatus(o.status);
    setWeight(String(o.weight ?? 0));
    setWastage(String(o.wastage ?? 0));
    setMakingCharges(String(o.makingCharges ?? 0));
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!editOrder) return;
      const res = await fetch(`/api/orders/${editOrder.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          weight: parseFloat(weight) || 0,
          wastage: parseFloat(wastage) || 0,
          makingCharges: parseFloat(makingCharges) || 0,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to update order");
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["reports-orders"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order updated successfully");
      setEditOrder(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const th: React.CSSProperties = {
    textAlign: "left", padding: "10px 16px", fontSize: "11px", fontWeight: 700,
    color: "#64748b", letterSpacing: "0.05em", textTransform: "uppercase", whiteSpace: "nowrap",
  };
  const td: React.CSSProperties = {
    padding: "10px 16px", fontSize: "13px", color: "#334155", whiteSpace: "nowrap",
  };
  const editFieldStyle: React.CSSProperties = {
    height: "36px", width: "100%", borderRadius: "6px", border: "1px solid #e2e8f0",
    padding: "0 12px", fontSize: "13px", color: "#0f172a", outline: "none",
  };

  return (
    <>
      <div className="rounded-md border overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
          <thead>
            <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
              {["Customer", "Karat", "Weight", "Total", "Due", "Status", "Date", "Employee", "Actions"].map((h) => (
                <th key={h} style={th}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  {Array.from({ length: 9 }).map((_, j) => (
                    <td key={j} style={{ padding: "10px 16px" }}><Skeleton className="h-5 w-full" /></td>
                  ))}
                </tr>
              ))
            ) : orders.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>
                  No orders found
                </td>
              </tr>
            ) : (
              orders.map((o) => (
                <tr
                  key={o.id}
                  style={{ borderBottom: "1px solid #eef2f7" }}
                  onMouseOver={(e) => (e.currentTarget.style.background = "#f0f7ff")}
                  onMouseOut={(e) => (e.currentTarget.style.background = "transparent")}
                >
                  <td style={{ ...td, fontWeight: 500, color: "#0f172a" }}>{o.customer?.name ?? "Unknown"}</td>
                  <td style={td}>{o.fineness ? `${o.fineness}` : "—"}</td>
                  <td style={td}>{(o.weight ?? 0).toFixed(3)}g</td>
                  <td style={td}>₹{(o.makingCharges ?? 0).toLocaleString("en-IN")}</td>
                  <td style={td}><DueBadge value={o.orderBalance ?? 0} /></td>
                  <td style={td}><MiniStatus status={o.status} /></td>
                  <td style={td}>{formatDate(o.recDate ?? o.createdAt)}</td>
                  <td style={td}>{o.employee?.name ?? "—"}</td>
                  <td style={td}>
                    <button
                      type="button"
                      onClick={() => openEdit(o)}
                      style={{
                        background: "white", border: "1px solid #2d6a9f", color: "#2d6a9f",
                        borderRadius: "4px", padding: "4px 10px", fontSize: "11px", fontWeight: 500,
                        cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px",
                      }}
                      onMouseOver={(e) => (e.currentTarget.style.background = "#e8f4fd")}
                      onMouseOut={(e) => (e.currentTarget.style.background = "white")}
                    >
                      <Pencil size={14} /> Edit
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Dialog open={!!editOrder} onOpenChange={(open) => !open && setEditOrder(null)}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader>
            <DialogTitle>Edit Order {editOrder ? `· Token ${editOrder.tokenNo}` : ""}</DialogTitle>
          </DialogHeader>
          <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 500, color: "#475569", display: "block", marginBottom: "4px" }}>Status</label>
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {EDIT_STATUSES.map((s) => (
                    <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 500, color: "#475569", display: "block", marginBottom: "4px" }}>Weight (g)</label>
              <input type="number" step="0.001" value={weight} onChange={(e) => setWeight(e.target.value)} style={editFieldStyle} />
            </div>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 500, color: "#475569", display: "block", marginBottom: "4px" }}>Wastage (g)</label>
              <input type="number" step="0.001" value={wastage} onChange={(e) => setWastage(e.target.value)} style={editFieldStyle} />
            </div>
            <div>
              <label style={{ fontSize: "12px", fontWeight: 500, color: "#475569", display: "block", marginBottom: "4px" }}>Making Charges (₹)</label>
              <input type="number" step="1" value={makingCharges} onChange={(e) => setMakingCharges(e.target.value)} style={editFieldStyle} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditOrder(null)}>Cancel</Button>
            <Button
              onClick={() => saveMutation.mutate()}
              disabled={saveMutation.isPending}
              style={{ background: "#2d6a9f", color: "white" }}
            >
              {saveMutation.isPending ? <Loader2 size={14} className="mr-2 animate-spin" /> : null}
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export default function ReportsPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const { data: monthlyData, isLoading: monthlyLoading } = useQuery({
    queryKey: ["reports-monthly", year],
    queryFn: async () => {
      const res = await fetch(`/api/reports?type=monthly&year=${year}`);
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  const { data: topCustomers, isLoading: customersLoading } = useQuery({
    queryKey: ["reports-top-customers"],
    queryFn: async () => {
      const res = await fetch("/api/reports?type=top-customers");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  const { data: employeeData, isLoading: employeeLoading } = useQuery({
    queryKey: ["reports-employees"],
    queryFn: async () => {
      const res = await fetch("/api/reports?type=employee");
      if (!res.ok) return [];
      return (await res.json()).data ?? [];
    },
  });

  const orderParams = new URLSearchParams();
  if (startDate) orderParams.set("startDate", startDate);
  if (endDate) orderParams.set("endDate", endDate);
  if (statusFilter && statusFilter !== "all") orderParams.set("status", statusFilter);

  const { data: orderReports, isLoading: ordersLoading } = useQuery({
    queryKey: ["reports-orders", startDate, endDate, statusFilter],
    queryFn: async () => {
      const res = await fetch(`/api/reports?${orderParams.toString()}`);
      if (!res.ok) return [] as ReportOrder[];
      return ((await res.json()).data ?? []) as ReportOrder[];
    },
  });

  const deliveryOrders = (orderReports ?? []).filter((o) => o.status === "delivery" || o.status === "delivered");

  const orderColumns: ColumnDef<ReportOrder>[] = [
    { id: "customerName", accessorFn: (row) => row.customer?.name ?? "", header: "Customer", cell: ({ row }) => row.original.customer?.name ?? "Unknown" },
    { id: "karat", header: "Karat", cell: ({ row }) => row.original.fineness ? `${row.original.fineness}` : "—" },
    { id: "weight", header: "Weight", cell: ({ row }) => `${(row.original.weight ?? 0).toFixed(3)}g` },
    { id: "total", header: "Total", cell: ({ row }) => `₹${(row.original.makingCharges ?? 0).toLocaleString("en-IN")}` },
    { id: "due", header: "Due", cell: ({ row }) => <DueBadge value={row.original.orderBalance ?? 0} /> },
    { id: "status", header: "Status", cell: ({ row }) => <MiniStatus status={row.original.status} /> },
    { id: "date", header: "Date", cell: ({ row }) => <span>{formatDate(row.original.recDate ?? row.original.createdAt)}</span> },
    { id: "employeeName", accessorFn: (row) => row.employee?.name ?? "", header: "Employee", cell: ({ row }) => row.original.employee?.name ?? "—" },
  ];

  const customerRows = (topCustomers ?? []) as CustomerRow[];
  const filteredCustomerRows = customerRows.filter((c) => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return true;
    const name = c.customer?.name?.toLowerCase() ?? "";
    const phone = c.customer?.phone ?? "";
    const id = (c.customer?.id ?? c.customerId).toLowerCase();
    return name.includes(q) || phone.includes(q) || id.includes(q);
  });

  const employeeColumns: ColumnDef<Record<string, unknown>>[] = [
    { accessorKey: "employee.name", header: "Employee", cell: ({ row }) => (row.original.employee as { name: string })?.name ?? "Unassigned" },
    { accessorKey: "employee.role", header: "Role", cell: ({ row }) => (row.original.employee as { role: string })?.role ?? "—" },
    { accessorKey: "_count.id", header: "Orders Handled", cell: ({ row }) => (row.original._count as { id: number })?.id ?? 0 },
    { accessorKey: "_sum.totalAmount", header: "Revenue", cell: ({ row }) => formatCurrency((row.original._sum as { totalAmount: number })?.totalAmount ?? 0) },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <FileText className="h-6 w-6 text-[#2d6a9f]" /> Reports
        </h2>
        <p className="text-muted-foreground text-sm mt-1">Analytics and business insights</p>
      </div>

      <Tabs defaultValue="monthly">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="monthly"><TrendingUp className="mr-1 h-3 w-3" />Monthly</TabsTrigger>
          <TabsTrigger value="orders"><Package className="mr-1 h-3 w-3" />Orders</TabsTrigger>
          <TabsTrigger value="customers"><Users className="mr-1 h-3 w-3" />Customers</TabsTrigger>
          <TabsTrigger value="delivery"><Truck className="mr-1 h-3 w-3" />Delivery</TabsTrigger>
          <TabsTrigger value="employees"><Users className="mr-1 h-3 w-3" />Employees</TabsTrigger>
        </TabsList>

        {/* Monthly */}
        <TabsContent value="monthly" className="space-y-4">
          <div className="flex items-center gap-4">
            <Select value={String(year)} onValueChange={(v) => setYear(parseInt(v))}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[2023, 2024, 2025, 2026].map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Revenue vs Expense — {year}</CardTitle></CardHeader>
            <CardContent>
              {monthlyLoading ? <Skeleton className="h-80 w-full" /> : (
                <ResponsiveContainer width="100%" height={320}>
                  <BarChart data={monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} />
                    <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                    <Legend />
                    <Bar dataKey="revenue" name="Revenue" fill="#B8860B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Expense" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Orders */}
        <TabsContent value="orders" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-40" placeholder="From" />
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" placeholder="To" />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-36"><SelectValue placeholder="All statuses" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {["receiving","pending","processing","completed","delivery","due"].map((s) => (
                  <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              onClick={() => exportToCSV(
                (orderReports ?? []).map((o) => ({
                  Customer: o.customer?.name ?? "Unknown", Phone: o.customer?.phone ?? "",
                  Karat: o.fineness ?? "", Weight: (o.weight ?? 0).toFixed(3),
                  Total: o.makingCharges ?? 0, Due: o.orderBalance ?? 0,
                  Status: o.status, Date: formatDate(o.recDate ?? o.createdAt),
                })),
                "order-report"
              )}
            >
              <Download className="mr-2 h-4 w-4" /> Export CSV
            </Button>
          </div>
          <OrdersReportTable orders={orderReports ?? []} isLoading={ordersLoading} />
        </TabsContent>

        {/* Customers */}
        <TabsContent value="customers">
          <div className="flex items-center justify-between mb-4 gap-3 flex-wrap">
            <div style={{ position: "relative", width: "320px", maxWidth: "100%" }}>
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Search by name, phone or customer ID..."
                className="pl-9"
              />
            </div>
            <Button
              variant="outline"
              onClick={() => exportToCSV(
                filteredCustomerRows.map((c) => ({
                  Name: c.customer?.name ?? "—",
                  CustomerID: c.customer?.id ?? c.customerId,
                  Phone: c.customer?.phone ?? "—",
                  Orders: c._count?.id ?? 0,
                  Due: (c.customer?.totalDue ?? 0).toFixed(3),
                })),
                "customers-report"
              )}
            >
              <Download className="mr-2 h-4 w-4" /> Export CSV
            </Button>
          </div>

          <div className="rounded-md border overflow-hidden">
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
              <thead>
                <tr style={{ background: "#f8fafc", borderBottom: "1px solid #e2e8f0" }}>
                  {["Customer Name", "Phone", "Orders", "Due"].map((h, i) => (
                    <th key={h} style={{
                      textAlign: i === 2 ? "center" : "left",
                      padding: "10px 16px", fontSize: "11px", fontWeight: 700,
                      color: "#64748b", letterSpacing: "0.05em", textTransform: "uppercase",
                      whiteSpace: "nowrap",
                    }}>{h}</th>
                  ))}
                  <th aria-label="Expand" style={{ width: "44px", padding: "10px 16px" }} />
                </tr>
              </thead>
              <tbody>
                {customersLoading ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 5 }).map((_, j) => (
                        <td key={j} style={{ padding: "10px 16px" }}>
                          <Skeleton className="h-5 w-full" />
                        </td>
                      ))}
                    </tr>
                  ))
                ) : filteredCustomerRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ padding: "32px", textAlign: "center", color: "#94a3b8" }}>
                      No customers found
                    </td>
                  </tr>
                ) : (
                  filteredCustomerRows.map((c) => {
                    const cid = c.customer?.id ?? c.customerId;
                    const isExpanded = expandedId === cid;
                    const due = c.customer?.totalDue ?? 0;
                    const dueNode =
                      due > 0 ? <span style={{ color: "#dc2626", fontWeight: 600 }}>↑ {due.toFixed(3)}g</span>
                      : due < 0 ? <span style={{ color: "#2563aa", fontWeight: 600 }}>↓ {Math.abs(due).toFixed(3)}g</span>
                      : <span style={{ color: "#16a34a", fontWeight: 600 }}>✓ Clear</span>;
                    return (
                      <React.Fragment key={cid}>
                        <tr
                          onClick={() => setExpandedId(isExpanded ? null : cid)}
                          style={{
                            cursor: "pointer",
                            background: isExpanded ? "#f0f7ff" : "transparent",
                            borderBottom: isExpanded ? "none" : "1px solid #eef2f7",
                            borderLeft: isExpanded ? "3px solid #2d6a9f" : "3px solid transparent",
                            transition: "background 0.15s ease",
                          }}
                          onMouseOver={(e) => { if (!isExpanded) e.currentTarget.style.background = "#f0f7ff"; }}
                          onMouseOut={(e) => { if (!isExpanded) e.currentTarget.style.background = "transparent"; }}
                        >
                          <td style={{ padding: "10px 16px", fontWeight: 500, color: "#0f172a" }}>
                            {c.customer?.name ?? "—"}
                          </td>
                          <td style={{ padding: "10px 16px", color: "#475569" }}>
                            {c.customer?.phone ?? "—"}
                          </td>
                          <td style={{ padding: "10px 16px", textAlign: "center", color: "#475569" }}>
                            {c._count?.id ?? 0}
                          </td>
                          <td style={{ padding: "10px 16px" }}>
                            {dueNode}
                          </td>
                          <td style={{ padding: "10px 16px", textAlign: "center" }}>
                            <ChevronDown
                              size={16}
                              style={{
                                color: "#94a3b8",
                                transition: "transform 0.2s ease",
                                transform: isExpanded ? "rotate(180deg)" : "rotate(0deg)",
                              }}
                            />
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr>
                            <td colSpan={5} style={{ padding: 0 }}>
                              <div style={{
                                background: "#f8fafc",
                                borderBottom: "1px solid #e2e8f0",
                                borderLeft: "3px solid #2d6a9f",
                                padding: "12px 24px",
                              }}>
                                <CustomerOrdersTable customerId={cid} />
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

          <p style={{ color: "#94a3b8", fontSize: "12px", textAlign: "center", marginTop: "8px" }}>
            Click on a customer row to view their order history
          </p>
        </TabsContent>

        {/* Delivery */}
        <TabsContent value="delivery">
          <DataTable columns={orderColumns} data={deliveryOrders} isLoading={ordersLoading} />
        </TabsContent>

        {/* Employees */}
        <TabsContent value="employees">
          <DataTable columns={employeeColumns} data={employeeData ?? []} isLoading={employeeLoading} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
