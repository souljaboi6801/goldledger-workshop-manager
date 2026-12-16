"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, UserCheck, Printer, Package, Search, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { StatusBadge } from "./receiving-tab";
import { PrintList } from "@/components/print-area";
import { apiFetch, readError } from "@/lib/api";

interface Employee { id: string; name: string; role: string; }
interface Order {
  id: string; tokenNo: number; billNo: string; recDate: string; contactNo: string;
  weight: number; finalWeight: number; status: string;
  customer: { id: string; name: string; phone: string; city: string | null; };
  model: { name: string } | null;
  employee: Employee | null;
}

const TH: React.CSSProperties = {
  padding: "0 12px", height: "34px", textAlign: "left",
  color: "var(--ord-thead-text)", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.06em", textTransform: "uppercase",
  whiteSpace: "nowrap", borderBottom: "1px solid var(--ord-thead-border)",
};

export function PendingTab() {
  const qc = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [employeeMap, setEmployeeMap] = useState<Record<string, string>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["orders", "pending"],
    queryFn: async () => {
      const res = await apiFetch("/orders?status=pending");
      if (!res.ok) {
        console.error("Pending orders fetch failed:", res.status);
        throw new Error("Failed to fetch pending orders");
      }
      const json = await res.json();
      return (json.data ?? []) as Order[];
    },
    refetchInterval: 10000,
  });

  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const res = await apiFetch("/employees");
      const j = await res.json();
      return (j.data ?? []) as Employee[];
    },
  });

  const assignMutation = useMutation({
    mutationFn: async ({ id, employeeId }: { id: string; employeeId: string }) => {
      const res = await apiFetch(`/orders/${id}/assign`, {
        method: "POST",
        body: JSON.stringify({ employeeId }),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["orders"] }),
  });

  /* FIX 4: delete mutation for pending orders */
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/orders/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: (_, deletedId) => {
      qc.invalidateQueries({ queryKey: ["orders", "pending"] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order deleted successfully");
      // Drop the deleted id from selection & employee map
      setSelected(prev => { const n = new Set(prev); n.delete(deletedId); return n; });
      setEmployeeMap(prev => { const { [deletedId]: _drop, ...rest } = prev; return rest; });
      setDeleteTarget(null);
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setDeleteTarget(null);
    },
  });

  const filteredOrders = orders.filter(o =>
    o.customer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );
  const selectedOrders = filteredOrders.filter(o => selected.has(o.id));

  const toggleSelect = (id: string) => setSelected(prev => {
    const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n;
  });
  const toggleAll = () => setSelected(prev =>
    prev.size === filteredOrders.length ? new Set() : new Set(filteredOrders.map(o => o.id))
  );

  const handleConfirmAssign = async () => {
    const toAssign = selectedOrders.filter((o: Order) => employeeMap[o.id]);
    if (!toAssign.length) { toast.error("Select orders and assign employees first"); return; }
    try {
      await Promise.all(toAssign.map((o: Order) =>
        assignMutation.mutateAsync({ id: o.id, employeeId: employeeMap[o.id] })
      ));
      toast.success(`${toAssign.length} order(s) moved to Processing`);
      setSelected(new Set()); setEmployeeMap({}); setConfirmOpen(false);
      qc.invalidateQueries({ queryKey: ["orders"] });
    } catch {
      toast.error("Some assignments failed");
    }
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
          }}>PENDING ORDERS</span>
          <span style={{
            background: "var(--ord-pill-bg)", color: "var(--ord-pill-text)",
            borderRadius: "20px", padding: "2px 10px",
            fontSize: "12px", fontWeight: 600,
            transition: "all 0.2s ease",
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
              <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0 }}>No pending orders</p>
              <p style={{ color: "#cbd5e1", fontSize: "12px", margin: 0 }}>
                Add an order in the Receiving tab first
              </p>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead style={{ position: "sticky", top: 0 }}>
                <tr style={{ background: "var(--ord-thead-bg)" }}>
                  <th style={{ ...TH, width: "40px", textAlign: "center" as const }}>
                    <Checkbox
                      checked={selected.size === filteredOrders.length && filteredOrders.length > 0}
                      onCheckedChange={toggleAll}
                    />
                  </th>
                  {["Bill No", "Token", "Date", "Time", "Customer", "Mobile", "Area", "Model", "Weight", "Final Wg", "Employee"].map(h => (
                    <th key={h} style={TH}>{h}</th>
                  ))}
                  {/* FIX 4: delete column */}
                  <th style={{ ...TH, width: "48px", textAlign: "center" as const }}></th>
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
                      <td style={{ padding: "0 12px", height: "42px", textAlign: "center" }}>
                        <Checkbox checked={isSel} onCheckedChange={() => toggleSelect(order.id)} />
                      </td>
                      <td style={{ padding: "0 12px", color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>{order.billNo}</td>
                      <td style={{ padding: "0 12px", color: "#B8860B", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "dd/MM/yy")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>{format(new Date(order.recDate), "HH:mm")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.customer.phone}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{formatMeasuredWeight(order.weight)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.finalWeight.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", minWidth: "150px" }}>
                        <Select
                          value={employeeMap[order.id] ?? ""}
                          onValueChange={(v) => setEmployeeMap(prev => ({ ...prev, [order.id]: v }))}
                        >
                          <SelectTrigger style={{
                            height: "30px", fontSize: "12px",
                            border: "1px solid var(--ord-border)", borderRadius: "4px",
                            background: "var(--ord-card)", minWidth: "130px",
                          }}>
                            <SelectValue placeholder="Select employee" />
                          </SelectTrigger>
                          <SelectContent>
                            {employees.map((e: Employee) => (
                              <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </td>
                      {/* FIX 4: delete button */}
                      <td style={{ padding: "0 8px", textAlign: "center" }}>
                        <button
                          onClick={(e) => { e.stopPropagation(); setDeleteTarget(order); }}
                          title="Delete order"
                          style={{
                            width: "28px", height: "28px", borderRadius: "4px",
                            background: "transparent", color: "#94a3b8",
                            border: "none", cursor: "pointer",
                            display: "inline-flex", alignItems: "center", justifyContent: "center",
                            transition: "all 0.15s ease",
                          }}
                          onMouseOver={(e) => {
                            e.currentTarget.style.background = "#fee2e2";
                            e.currentTarget.style.color = "#dc2626";
                            e.currentTarget.style.transform = "scale(1.1)";
                          }}
                          onMouseOut={(e) => {
                            e.currentTarget.style.background = "transparent";
                            e.currentTarget.style.color = "#94a3b8";
                            e.currentTarget.style.transform = "scale(1)";
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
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
            onClick={() => setConfirmOpen(true)}
            disabled={selected.size === 0}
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
            <UserCheck size={14} />
            ASSIGN ({selected.size})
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

      {/* Confirm Assignment Modal */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="max-w-4xl max-h-[80vh] flex flex-col p-0 overflow-hidden anim-scale">
          <DialogHeader className="p-0">
            <div style={{
              background: "var(--ord-formhead-bg)", borderBottom: "1px solid var(--ord-border)",
              padding: "16px 24px",
            }}>
              <DialogTitle style={{
                color: "var(--c-primary)", fontSize: "14px", fontWeight: 700,
                letterSpacing: "0.08em",
              }}>
                CONFIRM ASSIGNMENT
              </DialogTitle>
            </div>
          </DialogHeader>
          <div style={{ flex: 1, overflowY: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead>
                <tr style={{ background: "var(--ord-thead-bg)" }}>
                  {["Bill No", "Token", "Date", "Customer", "Mobile", "Area", "Model", "Weight", "Employee"].map(h => (
                    <th key={h} style={TH}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {selectedOrders.map((order: Order, i: number) => {
                  /* FIX 1: lookup employee by ID from the map populated in the pending table */
                  const emp = employees.find((e: Employee) => e.id === employeeMap[order.id]);
                  return (
                    <tr key={order.id} className="anim-row"
                      style={{
                        ["--row-index" as string]: i,
                        background: i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                        borderBottom: "1px solid var(--ord-divider)",
                      } as React.CSSProperties}>
                      <td style={{ padding: "0 12px", height: "42px", color: "var(--c-primary)", fontWeight: 700, fontFamily: "ui-monospace, monospace", whiteSpace: "nowrap" }}>{order.billNo}</td>
                      <td style={{ padding: "0 12px", color: "#B8860B", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{format(new Date(order.recDate), "dd/MM/yy")}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.customer.phone}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{formatMeasuredWeight(order.weight)}</td>
                      <td style={{ padding: "0 12px" }}>
                        {/* FIX 1: show actual employee NAME, not a status badge */}
                        {emp ? (
                          <span style={{ fontWeight: 600, color: "#1e3a5f" }}>
                            {emp.name}
                          </span>
                        ) : (
                          <span style={{ color: "#94a3b8", fontStyle: "italic", fontSize: "11px" }}>
                            — Unassigned —
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <DialogFooter style={{
            padding: "12px 20px", borderTop: "1px solid var(--ord-border)",
            background: "var(--ord-bg)",
          }}>
            <button onClick={() => setConfirmOpen(false)}
              className="btn-lift"
              style={{
                background: "var(--ord-card)", color: "var(--ord-text-secondary)",
                border: "1px solid var(--ord-border)", height: "36px", padding: "0 18px",
                borderRadius: "6px", fontSize: "13px", fontWeight: 500,
                cursor: "pointer",
              }}>
              CANCEL
            </button>
            <button
              onClick={handleConfirmAssign}
              disabled={assignMutation.isPending}
              className="btn-lift"
              style={{
                background: "var(--c-primary)", color: "white", border: "none",
                height: "36px", padding: "0 18px", borderRadius: "6px",
                fontSize: "13px", fontWeight: 600, cursor: "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
              onMouseOver={(e) => (e.currentTarget.style.background = "var(--c-primary-dark)")}
              onMouseOut={(e) => (e.currentTarget.style.background = "var(--c-primary)")}
            >
              {assignMutation.isPending && <Loader2 size={13} className="animate-spin" />}
              CONFIRM ASSIGN
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* FIX 4: Delete confirmation dialog */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="anim-scale">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Pending Order</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>Delete <strong>Token #{deleteTarget.tokenNo}</strong> for <strong>{deleteTarget.customer.name}</strong>? This order will be permanently removed.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
              className="btn-lift"
              style={{ background: "#dc2626", color: "white" }}
            >
              {deleteMutation.isPending && <Loader2 size={14} className="animate-spin mr-2" />}
              Delete Order
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* FIX 8: printable pending list */}
      <PrintList
        title="Pending Orders"
        headers={["Token", "Customer", "Model", "Weight", "Employee"]}
        rows={filteredOrders.map(o => [
          o.tokenNo, o.customer.name, o.model?.name ?? "-",
          `${formatMeasuredWeight(o.weight)}g`, o.employee?.name ?? "-",
        ])}
      />
    </div>
  );
}
