"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Truck, Package, Search, Printer, MessageSquare } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { PrintList } from "@/components/print-area";

interface Order {
  id: string; tokenNo: number; billNo: string; recDate: string; contactNo: string;
  weight: number; finalWeight: number; finishedWeight: number | null;
  wastage: number; totalWeight: number | null; givenWeight: number | null;
  orderBalance: number; expectedDelivery: string | null;
  customer: { name: string; phone: string | null; city: string | null; };
  model: { name: string } | null;
}

/* Expected-delivery cell: red+Overdue if past, amber+Today if today, else grey */
function ExpectedCell({ value }: { value: string | null }) {
  if (!value) return <span style={{ color: "#94a3b8" }}>—</span>;
  const d = new Date(value);
  if (isNaN(d.getTime())) return <span style={{ color: "#94a3b8" }}>—</span>;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const overdue = day.getTime() < today.getTime();
  const isToday = day.getTime() === today.getTime();
  const color = overdue ? "#dc2626" : isToday ? "#d97706" : "#64748b";
  const text = d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  return (
    <span style={{ color, whiteSpace: "nowrap", display: "inline-flex", alignItems: "center", gap: "6px" }}>
      {text}
      {overdue && <span style={{ background: "#fee2e2", color: "#dc2626", fontSize: "9px", fontWeight: 700, padding: "1px 6px", borderRadius: "10px" }}>Overdue</span>}
      {isToday && <span style={{ background: "#fef3c7", color: "#92400e", fontSize: "9px", fontWeight: 700, padding: "1px 6px", borderRadius: "10px" }}>Today</span>}
    </span>
  );
}

const TH: React.CSSProperties = {
  padding: "0 12px", height: "34px", textAlign: "left",
  color: "var(--ord-thead-text)", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.06em", textTransform: "uppercase",
  whiteSpace: "nowrap", borderBottom: "1px solid var(--ord-thead-border)",
};

export function DeliveryTab() {
  const qc = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["orders", "completed"],
    queryFn: async () => {
      const res = await fetch("/api/orders/completed-status");
      if (!res.ok) throw new Error("Failed");
      return ((await res.json()).data ?? []) as Order[];
    },
  });

  const deliverMutation = useMutation({
    mutationFn: async ({ id, givenWeight }: { id: string; givenWeight?: number }) => {
      const res = await fetch(`/api/orders/${id}/deliver`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ givenWeight }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
    },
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

  const handleDeliver = async () => {
    const toDeliver = filteredOrders.filter(o => selected.has(o.id));
    if (!toDeliver.length) return;
    setBusy(true);
    try {
      // Given weight = original receiving weight (read-only, FIX 11)
      await Promise.all(toDeliver.map(o =>
        deliverMutation.mutateAsync({ id: o.id, givenWeight: o.weight })
      ));
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success(`${toDeliver.length} order(s) marked as Delivered`);
      setSelected(new Set());
    } catch { toast.error("Some deliveries failed"); }
    finally { setBusy(false); }
  };

  // FIX 16: deliver AND send a Tamil WhatsApp notification per order
  const handleDeliverWithMessage = async () => {
    const toDeliver = filteredOrders.filter(o => selected.has(o.id));
    if (!toDeliver.length) return;
    setBusy(true);
    let delivered = 0, sent = 0;
    const skipped: string[] = [];
    try {
      for (const o of toDeliver) {
        await deliverMutation.mutateAsync({ id: o.id, givenWeight: o.weight });
        delivered++;
        toast.message(`Delivering and sending messages… ${delivered}/${toDeliver.length}`);
        try {
          const res = await fetch("/api/whatsapp/send-delivery", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ orderId: o.id }),
          });
          const data = await res.json();
          if (data.skipped) skipped.push(o.customer.name);
          else if (data.success) sent++;
        } catch { /* WhatsApp failure must not block delivery */ }
      }
      qc.invalidateQueries({ queryKey: ["orders"] });
      let msg = `${delivered} order(s) delivered, ${sent} WhatsApp message(s) sent`;
      if (skipped.length) msg += ` · Skipped (no phone): ${skipped.join(", ")}`;
      toast.success(msg);
      setSelected(new Set());
    } catch { toast.error("Some deliveries failed"); }
    finally { setBusy(false); }
  };

  return (
    <div className="anim-fade" style={{ padding: "20px", background: "var(--ord-bg)", minHeight: "100%" }}>
      <div className="card-hover" style={{
        background: "var(--ord-card)", borderRadius: "10px",
        border: "1px solid var(--ord-border)",
        overflow: "hidden", display: "flex", flexDirection: "column",
      }}>

        <div style={{
          background: "var(--ord-card)", borderBottom: "1px solid var(--ord-border)",
          padding: "14px 16px", display: "flex",
          justifyContent: "space-between", alignItems: "center",
        }}>
          <span style={{
            color: "#2d6a9f", fontSize: "12px", fontWeight: 700,
            letterSpacing: "0.08em",
          }}>ORDER DELIVERY</span>
          <span style={{
            background: "var(--ord-pill-bg)", color: "var(--ord-pill-text)",
            borderRadius: "20px", padding: "2px 10px",
            fontSize: "12px", fontWeight: 600,
            transition: "all 0.2s ease",
          }}>{filteredOrders.length}</span>
        </div>

        <div style={{
          background: "var(--ord-bg)", borderBottom: "1px solid var(--ord-border)",
          padding: "10px 14px",
        }}>
          <div style={{ position: "relative", maxWidth: "320px" }}>
            <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input value={searchTerm} onChange={e => setSearchTerm(e.target.value)}
              placeholder="Search by customer name..."
              style={{
                width: "100%", height: "32px", border: "1px solid var(--ord-border)",
                borderRadius: "6px", fontSize: "12px",
                padding: "0 10px 0 30px", background: "var(--ord-card)",
                outline: "none", color: "var(--ord-text)",
              }} />
          </div>
        </div>

        <div style={{ flex: 1, overflowX: "auto" }}>
          {isLoading ? (
            <div style={{ padding: "12px" }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="shimmer-bar" style={{
                  height: "42px", borderRadius: "4px", marginBottom: "4px",
                }} />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div style={{
              display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center",
              height: "200px", gap: "8px",
            }}>
              <Package size={40} style={{ color: "#cbd5e1" }} />
              <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0 }}>No orders ready for delivery</p>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ background: "var(--ord-thead-bg)" }}>
                  <th style={{ ...TH, width: "40px", textAlign: "center" as const }}>
                    <Checkbox checked={selected.size === filteredOrders.length && filteredOrders.length > 0} onCheckedChange={toggleAll} />
                  </th>
                  {["Bill No", "Token", "Date", "Time", "Customer", "Mobile", "Area", "Model", "Expected", "Finished Wg", "Wastage", "Total Wg", "Given Wg", "Balance"].map(h => (
                    <th key={h} style={TH}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((order, i) => {
                  const isSel = selected.has(order.id);
                  const balPos = order.orderBalance > 0;
                  return (
                    <tr key={order.id}
                      className="anim-row"
                      style={{
                        ["--row-index" as string]: i,
                        background: isSel ? "var(--ord-row-sel)" : i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                        borderBottom: "1px solid var(--ord-divider)",
                        borderLeft: isSel ? "3px solid #c8960c" : "3px solid transparent",
                        transition: "background-color 0.12s ease",
                      } as React.CSSProperties}
                      onMouseOver={(e) => { if (!isSel) e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                      onMouseOut={(e) => { if (!isSel) e.currentTarget.style.background = i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)"; }}
                    >
                      <td style={{ padding: "0 12px", height: "42px", textAlign: "center" }}>
                        <Checkbox checked={isSel} onCheckedChange={() => toggle(order.id)} />
                      </td>
                      <td style={{ padding: "0 12px", color: "#2d6a9f", fontWeight: 700, fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>{order.billNo}</td>
                      <td style={{ padding: "0 12px", color: "#B8860B", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "dd/MM/yy")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "HH:mm")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>
                        {order.customer.phone || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span>}
                      </td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px" }}><ExpectedCell value={order.expectedDelivery} /></td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.finishedWeight?.toFixed(3) ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.wastage.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.totalWeight?.toFixed(3) ?? "—"}</td>
                      {/* FIX 11: Given Weight is read-only = original weight from receiving */}
                      <td style={{ padding: "0 12px", color: "#0f172a", fontWeight: 600 }}>
                        {order.weight?.toFixed(3) ?? "0.000"}
                      </td>
                      <td style={{ padding: "0 12px", fontWeight: 600, color: balPos ? "#dc2626" : "#16a34a" }}>
                        {order.orderBalance.toFixed(3)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <div style={{
          background: "var(--ord-bg)", borderTop: "1px solid var(--ord-border)",
          padding: "12px 20px", display: "flex", justifyContent: "space-between",
        }}>
          <button
            onClick={() => setTimeout(() => window.print(), 100)}
            className="btn-lift"
            style={{
              background: "var(--ord-card)", color: "#2d6a9f",
              border: "1px solid #2d6a9f", height: "36px", padding: "0 16px",
              borderRadius: "6px", fontSize: "13px", fontWeight: 500,
              cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
            }}
            onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
            onMouseOut={(e) => (e.currentTarget.style.background = "var(--ord-card)")}
          >
            <Printer size={13} /> PRINT
          </button>
          <div style={{ display: "flex", gap: "8px" }}>
            {/* Plain deliver — no WhatsApp */}
            <button
              onClick={handleDeliver}
              disabled={selected.size === 0 || busy}
              className="btn-lift"
              style={{
                background: "white",
                color: selected.size === 0 ? "#94a3b8" : "#2d6a9f",
                border: `1px solid ${selected.size === 0 ? "#cbd5e1" : "#2d6a9f"}`,
                height: "36px", padding: "0 18px",
                borderRadius: "6px", fontSize: "13px", fontWeight: 600,
                cursor: selected.size === 0 || busy ? "not-allowed" : "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
            >
              <Truck size={14} />
              DELIVER ({selected.size})
            </button>
            {/* Deliver + Tamil WhatsApp notification */}
            <button
              onClick={handleDeliverWithMessage}
              disabled={selected.size === 0 || busy}
              className="btn-lift"
              style={{
                background: selected.size === 0 ? "#94a3b8" : "#2d6a9f",
                color: "white", border: "none", height: "36px", padding: "0 20px",
                borderRadius: "6px", fontSize: "13px", fontWeight: 600,
                cursor: selected.size === 0 || busy ? "not-allowed" : "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
              onMouseOver={(e) => { if (selected.size > 0 && !busy) e.currentTarget.style.background = "#1e4f7a"; }}
              onMouseOut={(e) => { if (selected.size > 0) e.currentTarget.style.background = "#2d6a9f"; }}
            >
              {busy ? <Loader2 size={14} className="animate-spin" /> : <MessageSquare size={14} />}
              SEND MESSAGE &amp; DELIVER ({selected.size})
            </button>
          </div>
        </div>
      </div>

      {/* FIX 8: printable delivery list */}
      <PrintList
        title="Orders Ready for Delivery"
        headers={["Token", "Customer", "Model", "Finished Wt", "Total Wt", "Given Wt", "Balance"]}
        rows={filteredOrders.map(o => [
          o.tokenNo, o.customer.name, o.model?.name ?? "-",
          o.finishedWeight?.toFixed(3) ?? "-", o.totalWeight?.toFixed(3) ?? "-",
          `${o.weight.toFixed(3)}g`, o.orderBalance.toFixed(3),
        ])}
      />
    </div>
  );
}
