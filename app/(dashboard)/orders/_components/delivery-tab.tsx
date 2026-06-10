"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Truck, Package, Search } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";

interface Order {
  id: string; tokenNo: number; recDate: string; contactNo: string;
  weight: number; finalWeight: number; finishedWeight: number | null;
  wastage: number; totalWeight: number | null; givenWeight: number | null;
  orderBalance: number;
  customer: { name: string; phone: string; city: string | null; };
  model: { name: string } | null;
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
  const [givenWeights, setGivenWeights] = useState<Record<string, string>>({});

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
    try {
      await Promise.all(toDeliver.map(o =>
        deliverMutation.mutateAsync({ id: o.id, givenWeight: givenWeights[o.id] ? parseFloat(givenWeights[o.id]) : undefined })
      ));
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success(`${toDeliver.length} order(s) marked as Delivered`);
      setSelected(new Set()); setGivenWeights({});
    } catch { toast.error("Some deliveries failed"); }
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
                  {["Order No", "Date", "Time", "Customer", "Mobile", "Area", "Model", "Finished Wg", "Wastage", "Total Wg", "Given Wg", "Balance"].map(h => (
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
                      <td style={{ padding: "0 12px", color: "#c8960c", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "dd/MM/yy")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "HH:mm")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.customer.phone}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.finishedWeight?.toFixed(3) ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.wastage.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.totalWeight?.toFixed(3) ?? "—"}</td>
                      <td style={{ padding: "0 12px", width: "110px" }}>
                        <input type="text" inputMode="decimal" placeholder="0.000"
                          value={givenWeights[order.id] ?? ""}
                          onChange={e => setGivenWeights(prev => ({ ...prev, [order.id]: e.target.value.replace(/[^0-9.]/g, "") }))}
                          style={{
                            height: "28px", width: "100%",
                            border: "1px solid var(--ord-border)", borderRadius: "4px",
                            background: "var(--ord-input-bg)", color: "var(--ord-text)",
                            fontSize: "12px", padding: "0 6px", outline: "none",
                          }} />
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
          padding: "12px 20px", display: "flex", justifyContent: "flex-end",
        }}>
          <button
            onClick={handleDeliver}
            disabled={selected.size === 0 || deliverMutation.isPending}
            className="btn-lift"
            style={{
              background: selected.size === 0 ? "#94a3b8" : "#2d6a9f",
              color: "white", border: "none", height: "36px", padding: "0 24px",
              borderRadius: "6px", fontSize: "13px", fontWeight: 600,
              cursor: selected.size === 0 ? "not-allowed" : "pointer",
              display: "flex", alignItems: "center", gap: "6px",
            }}
            onMouseOver={(e) => { if (selected.size > 0) e.currentTarget.style.background = "#1e4f7a"; }}
            onMouseOut={(e) => { if (selected.size > 0) e.currentTarget.style.background = "#2d6a9f"; }}
          >
            {deliverMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Truck size={14} />}
            DELIVER ({selected.size})
          </button>
        </div>
      </div>
    </div>
  );
}
