"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, CheckCircle, Printer, Package, Search } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { PrintList } from "@/components/print-area";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { apiFetch, readError } from "@/lib/api";

interface Order {
  id: string; tokenNo: number; billNo: string; recDate: string; contactNo: string;
  weight: number; finalWeight: number; status: string;
  customer: { id: string; name: string; phone: string; city: string | null };
  model: { name: string } | null;
  employee: { id: string; name: string } | null;
}

const TH: React.CSSProperties = {
  padding: "0 12px", height: "34px", textAlign: "left",
  color: "var(--ord-thead-text)", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.06em", textTransform: "uppercase",
  whiteSpace: "nowrap", borderBottom: "1px solid var(--ord-thead-border)",
};

export function ProcessingTab() {
  const qc = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["orders", "processing", "unconfirmed"],
    queryFn: async () => {
      const res = await apiFetch("/orders/processing?confirmed=false");
      if (!res.ok) throw new Error("Failed to fetch processing orders");
      return ((await res.json()).data ?? []) as Order[];
    },
    refetchInterval: 10000,
  });

  const confirmMutation = useMutation({
    mutationFn: async (ids: string[]) => {
      const res = await apiFetch("/orders/confirm-processing", {
        method: "POST",
        body: JSON.stringify({ ids }),
      });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as { count: number };
    },
    onSuccess: (data) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success(`${data.count} order(s) moved to the Completed queue`);
      setSelected(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const filteredOrders = orders.filter(o =>
    o.customer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const toggle = (id: string) => setSelected(prev => {
    const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n;
  });
  const toggleAll = () => setSelected(prev =>
    prev.size === filteredOrders.length ? new Set() : new Set(filteredOrders.map(o => o.id))
  );

  const handleConfirm = () => {
    if (selected.size === 0) return;
    confirmMutation.mutate(Array.from(selected));
  };

  return (
    <div className="anim-fade" style={{ padding: "20px", background: "var(--ord-bg)", minHeight: "100%" }}>
      <div className="card-hover" style={{
        background: "var(--ord-card)", borderRadius: "10px",
        border: "1px solid var(--ord-border)",
        overflow: "hidden", display: "flex", flexDirection: "column",
      }}>

        {/* Header */}
        <div style={{
          background: "var(--ord-card)", borderBottom: "1px solid var(--ord-border)",
          padding: "14px 16px", display: "flex",
          justifyContent: "space-between", alignItems: "center",
        }}>
          <span style={{
            color: "var(--c-primary)", fontSize: "12px", fontWeight: 700,
            letterSpacing: "0.08em",
          }}>PROCESSING ORDERS</span>
          <span style={{
            background: "var(--ord-pill-bg)", color: "var(--ord-pill-text)",
            borderRadius: "20px", padding: "2px 10px",
            fontSize: "12px", fontWeight: 600,
          }}>
            {filteredOrders.length}
          </span>
        </div>

        {/* Search */}
        <div style={{
          background: "var(--ord-bg)", borderBottom: "1px solid var(--ord-border)",
          padding: "10px 14px",
        }}>
          <div style={{ position: "relative", maxWidth: "320px" }}>
            <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search by customer name..."
              style={{
                width: "100%", height: "32px", border: "1px solid var(--ord-border)",
                borderRadius: "6px", fontSize: "12px",
                padding: "0 10px 0 30px", background: "var(--ord-card)",
                outline: "none", color: "var(--ord-text)",
              }}
            />
          </div>
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflowX: "auto" }}>
          {isLoading ? (
            <div style={{ padding: "12px" }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="shimmer-bar" style={{ height: "42px", borderRadius: "4px", marginBottom: "4px" }} />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div style={{
              display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center",
              height: "200px", gap: "8px",
            }}>
              <Package size={40} style={{ color: "#cbd5e1" }} />
              <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0 }}>No orders in processing</p>
              <p style={{ color: "#cbd5e1", fontSize: "12px", margin: 0 }}>
                Assign an order to an employee in the Pending tab first
              </p>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead style={{ position: "sticky", top: 0 }}>
                <tr style={{ background: "var(--ord-thead-bg)" }}>
                  {["Bill No", "Token", "Date", "Order Time", "Customer Name", "Mobile No", "Area", "Model Name", "Weight", "Final Weight", "Employee Name"].map(h => (
                    <th key={h} style={TH}>{h}</th>
                  ))}
                  <th style={{ ...TH, width: "70px", textAlign: "center" as const }}>Confirm</th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((order, i) => {
                  const isSel = selected.has(order.id);
                  return (
                    <tr key={order.id}
                      className="anim-row"
                      style={{
                        ["--row-index" as string]: i,
                        background: isSel ? "var(--ord-row-sel)" : i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                        borderBottom: "1px solid var(--ord-divider)",
                        borderLeft: isSel ? "3px solid #c8960c" : "3px solid transparent",
                        transition: "background-color 0.12s ease, border-left-width 0.1s ease",
                      } as React.CSSProperties}
                      onMouseOver={(e) => { if (!isSel) e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                      onMouseOut={(e) => { if (!isSel) e.currentTarget.style.background = i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)"; }}
                    >
                      <td style={{ padding: "0 12px", height: "42px", color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>{order.billNo}</td>
                      <td style={{ padding: "0 12px", color: "#B8860B", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "dd/MM/yy")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "HH:mm")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.customer.phone}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{formatMeasuredWeight(order.weight)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.finalWeight.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "#1e3a5f", fontWeight: 600 }}>{order.employee?.name ?? "— Unassigned —"}</td>
                      <td style={{ padding: "0 12px", textAlign: "center" }}>
                        <Checkbox checked={isSel} onCheckedChange={() => toggle(order.id)} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Footer */}
        <div style={{
          background: "var(--ord-bg)", borderTop: "1px solid var(--ord-border)",
          padding: "12px 20px", display: "flex", gap: "8px",
        }}>
          <button
            onClick={handleConfirm}
            disabled={selected.size === 0 || confirmMutation.isPending}
            className={`btn-lift ${selected.size > 0 ? "anim-pulse-gold" : ""}`}
            style={{
              background: selected.size === 0 ? "#94a3b8" : "var(--c-primary)",
              color: "white", border: "none", height: "36px", padding: "0 18px",
              borderRadius: "6px", fontSize: "13px", fontWeight: 600,
              cursor: selected.size === 0 ? "not-allowed" : "pointer",
              display: "flex", alignItems: "center", gap: "6px",
            }}
            onMouseOver={(e) => { if (selected.size > 0) e.currentTarget.style.background = "var(--c-primary-dark)"; }}
            onMouseOut={(e) => { if (selected.size > 0) e.currentTarget.style.background = "var(--c-primary)"; }}
          >
            {confirmMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle size={14} />}
            CONFIRM &amp; MOVE TO COMPLETED QUEUE ({selected.size})
          </button>
          <button
            onClick={() => setTimeout(() => window.print(), 100)}
            className="btn-lift"
            style={{
              background: "var(--ord-card)", color: "var(--c-primary)",
              border: "1px solid var(--c-primary)", height: "36px", padding: "0 16px",
              borderRadius: "6px", fontSize: "13px", fontWeight: 500,
              cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
            }}
            onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
            onMouseOut={(e) => (e.currentTarget.style.background = "var(--ord-card)")}
          >
            <Printer size={13} /> PRINT
          </button>
        </div>
      </div>

      {/* FIX 8: printable list */}
      <PrintList
        title="Processing Orders"
        headers={["Token", "Customer", "Model", "Weight", "Employee"]}
        rows={filteredOrders.map(o => [
          o.tokenNo, o.customer.name, o.model?.name ?? "-",
          `${formatMeasuredWeight(o.weight)}g`, o.employee?.name ?? "-",
        ])}
      />
    </div>
  );
}
