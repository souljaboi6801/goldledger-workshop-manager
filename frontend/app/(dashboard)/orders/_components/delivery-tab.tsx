"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Truck, Package, Search, Printer, MessageSquare } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { PrintList } from "@/components/print-area";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { apiFetch, readError } from "@/lib/api";

interface Order {
  id: string; tokenNo: number; billNo: string; recDate: string; contactNo: string;
  weight: number; finalWeight: number; finishedWeight: number | null;
  wastage: number; totalWeight: number | null; givenWeight: number | null;
  orderBalance: number; expectedDelivery: string | null;
  customer: { name: string; phone: string | null; city: string | null; };
  model: { name: string } | null;
  employee: { name: string } | null;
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
      const res = await apiFetch("/orders/completed-status");
      if (!res.ok) throw new Error("Failed");
      return ((await res.json()).data ?? []) as Order[];
    },
  });

  const deliverMutation = useMutation({
    mutationFn: async ({ id, givenWeight }: { id: string; givenWeight?: number }) => {
      const res = await apiFetch(`/orders/${id}/deliver`, {
        method: "POST",
        body: JSON.stringify({ givenWeight }),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
  });

  const filteredOrders = orders.filter(o =>
    o.customer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  // DISPLAY-ONLY consolidation: the combined finished weight / wastage and the bill-level
  // balance are stored only on the bill's primary (lowest-id) row; sibling rows store 0.
  // Sum them per bill (billNo + tokenNo) so EVERY row in a bill shows the same combined
  // figures instead of a misleading 0.000. Storage is untouched.
  const billAgg = useMemo(() => {
    const m = new Map<string, { finished: number; wastage: number; balance: number }>();
    for (const o of orders) {
      const key = `${o.billNo}|${o.tokenNo}`;
      const e = m.get(key) ?? { finished: 0, wastage: 0, balance: 0 };
      e.finished += o.finishedWeight ?? 0;
      e.wastage += o.wastage ?? 0;
      e.balance += o.orderBalance ?? 0;
      m.set(key, e);
    }
    return m;
  }, [orders]);
  const aggOf = (o: Order) =>
    billAgg.get(`${o.billNo}|${o.tokenNo}`) ?? { finished: 0, wastage: 0, balance: 0 };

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

  // Deliver AND send ONE consolidated Tamil WhatsApp per bill-batch (items finished/
  // delivered together). Selected items are grouped by bill+token; each group is
  // delivered in a single call that sends one message (partial or final).
  const handleDeliverWithMessage = async () => {
    const toDeliver = filteredOrders.filter(o => selected.has(o.id));
    if (!toDeliver.length) return;
    setBusy(true);

    // Group the selection by bill (billNo + tokenNo).
    const groups = new Map<string, Order[]>();
    for (const o of toDeliver) {
      const key = `${o.billNo}|${o.tokenNo}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push(o);
    }

    let delivered = 0, sent = 0, done = 0, failed = 0, blocked = 0, notDelivered = 0;
    const skipped: string[] = [];
    try {
      for (const [, group] of groups) {
        done++;
        toast.message(`Delivering and sending messages… ${done}/${groups.size}`);
        try {
          const res = await apiFetch("/orders/deliver-batch", {
            method: "POST",
            body: JSON.stringify({ orderIds: group.map(o => o.id) }),
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error ?? "Failed");
          delivered += data.delivered ?? group.length;
          if (data.whatsapp === "sent") sent++;
          else if (data.whatsapp === "skipped") skipped.push(group[0].customer.name);
          else if (data.whatsapp === "blocked") blocked++;
          else failed++;
        } catch { notDelivered += group.length; /* one bill must not block the rest */ }
      }
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      let msg = `${delivered} order(s) delivered, ${sent} WhatsApp message(s) sent`;
      if (skipped.length) msg += ` · Skipped (no phone): ${skipped.join(", ")}`;
      if (blocked) msg += ` · ${blocked} not sent (demo only messages the test number)`;
      if (failed) msg += ` · ${failed} could not be sent`;
      if (notDelivered) toast.error(`${msg} · ${notDelivered} order(s) NOT delivered, please reload`);
      else toast.success(msg);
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
            color: "var(--c-primary)", fontSize: "12px", fontWeight: 700,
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
                  {["Bill No", "Token", "Date", "Time", "Customer", "Mobile", "Area", "Model", "Employee", "Expected", "Final Wg", "Finished Wg", "Wastage", "Total Wg", "Given Wg", "Balance"].map(h => (
                    <th key={h} style={TH}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((order, i) => {
                  const isSel = selected.has(order.id);
                  const agg = aggOf(order);
                  const balPos = agg.balance > 0;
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
                      <td style={{ padding: "0 12px", color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>{order.billNo}</td>
                      <td style={{ padding: "0 12px", color: "#B8860B", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "dd/MM/yy")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "HH:mm")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>
                        {order.customer.phone || <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span>}
                      </td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.employee?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px" }}><ExpectedCell value={order.expectedDelivery} /></td>
                      {/* Final Weight = the per-item receiving-time estimate (individual). */}
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.finalWeight?.toFixed(3) ?? "—"}</td>
                      {/* Finished/Wastage/Total/Balance: bill-level combined figures shown on every sibling row. */}
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{agg.finished.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{agg.wastage.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{(agg.finished + agg.wastage).toFixed(3)}</td>
                      {/* FIX 11: Given Weight is read-only = original weight from receiving */}
                      <td style={{ padding: "0 12px", color: "#0f172a", fontWeight: 600 }}>
                        {order.weight?.toFixed(3) ?? "0.000"}
                      </td>
                      <td style={{ padding: "0 12px", fontWeight: 600, color: balPos ? "#dc2626" : "#16a34a" }}>
                        {agg.balance.toFixed(3)}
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
          <div style={{ display: "flex", gap: "8px" }}>
            {/* Plain deliver — no WhatsApp */}
            <button
              onClick={handleDeliver}
              disabled={selected.size === 0 || busy}
              className="btn-lift"
              style={{
                background: "white",
                color: selected.size === 0 ? "#94a3b8" : "var(--c-primary)",
                border: `1px solid ${selected.size === 0 ? "#cbd5e1" : "var(--c-primary)"}`,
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
                background: selected.size === 0 ? "#94a3b8" : "var(--c-primary)",
                color: "white", border: "none", height: "36px", padding: "0 20px",
                borderRadius: "6px", fontSize: "13px", fontWeight: 600,
                cursor: selected.size === 0 || busy ? "not-allowed" : "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
              onMouseOver={(e) => { if (selected.size > 0 && !busy) e.currentTarget.style.background = "var(--c-primary-dark)"; }}
              onMouseOut={(e) => { if (selected.size > 0) e.currentTarget.style.background = "var(--c-primary)"; }}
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
        headers={["Token", "Customer", "Model", "Final Wt", "Finished Wt", "Total Wt", "Given Wt", "Balance"]}
        rows={filteredOrders.map(o => {
          const a = aggOf(o);
          return [
            o.tokenNo, o.customer.name, o.model?.name ?? "-",
            o.finalWeight?.toFixed(3) ?? "-", a.finished.toFixed(3), (a.finished + a.wastage).toFixed(3),
            `${formatMeasuredWeight(o.weight)}g`, a.balance.toFixed(3),
          ];
        })}
      />
    </div>
  );
}
