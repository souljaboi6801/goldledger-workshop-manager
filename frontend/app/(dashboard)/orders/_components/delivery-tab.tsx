"use client";

import { useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Truck, Printer, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Cell, DueKey, ListState, PanelHeading, RowsTable, SearchBox, dueTone } from "@/components/screen-parts";
import { PrintList } from "@/components/print-area";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { cn } from "@/lib/utils";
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

/* Expected-delivery cell: says Overdue if past, Today if today */
function ExpectedCell({ value }: { value: string | null }) {
  if (!value) return <>—</>;
  const d = new Date(value);
  if (isNaN(d.getTime())) return <>—</>;
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const overdue = day.getTime() < today.getTime();
  const isToday = day.getTime() === today.getTime();
  return (
    <>
      <span className="block whitespace-nowrap tabular-nums">
        {d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
      </span>
      {overdue && <span className="text-sm font-semibold text-destructive">Overdue</span>}
      {isToday && <span className="text-sm font-semibold">Today</span>}
    </>
  );
}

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
    <section aria-label="Order delivery">
      <PanelHeading title="Order delivery" count={filteredOrders.length}>
        <SearchBox value={searchTerm} onChange={setSearchTerm} />
        <Button className="w-full sm:w-auto" onClick={handleDeliverWithMessage} disabled={selected.size === 0 || busy}>
          {busy ? <Loader2 className="animate-spin" /> : <MessageSquare />} Send message &amp; deliver ({selected.size})
        </Button>
        {/* Plain deliver — no WhatsApp */}
        <Button variant="outline" className="flex-1 sm:flex-none" onClick={handleDeliver} disabled={selected.size === 0 || busy}>
          <Truck /> Deliver ({selected.size})
        </Button>
        <Button variant="outline" onClick={() => setTimeout(() => window.print(), 100)}><Printer /> Print</Button>
      </PanelHeading>

      <ListState loading={isLoading} empty={filteredOrders.length === 0} title="No orders ready for delivery" hint="Finish an order in the Completed tab first">
        <RowsTable cardsBelow={960}>
          <thead>
            <tr>
              <th className="keep">
                <Checkbox aria-label="Select all" checked={selected.size === filteredOrders.length && filteredOrders.length > 0} onCheckedChange={toggleAll} />
                <span className="cards-only">Select all</span>
              </th>
              <th>Bill No</th>
              <th>Customer</th>
              <th>Date</th>
              <th>Model</th>
              <th>Expected</th>
              <th className="num">Final Wg</th>
              <th className="num">Finished Wg</th>
              <th className="num">Wastage</th>
              <th className="num">Total Wg</th>
              <th className="num">Given Wg</th>
              <th className="num">Balance</th>
            </tr>
          </thead>
          <tbody>
            {filteredOrders.map((order) => {
              const isSel = selected.has(order.id);
              const agg = aggOf(order);
              return (
                <tr key={order.id} data-selected={isSel}>
                  <td className="pick"><Checkbox aria-label={`Select bill ${order.billNo}`} checked={isSel} onCheckedChange={() => toggle(order.id)} /></td>
                  <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${order.tokenNo}`}>{order.billNo}</Cell>
                  <Cell label="Customer" className="font-medium" sub={
                    <>
                      <span className="block">{order.customer.city ?? "—"}</span>
                      <span className="tabular-nums">{order.customer.phone || "No phone"}</span>
                    </>
                  }>{order.customer.name}</Cell>
                  <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={format(new Date(order.recDate), "HH:mm")}>{format(new Date(order.recDate), "dd/MM/yy")}</Cell>
                  <Cell label="Model" sub={order.employee?.name ?? "—"}>{order.model?.name ?? "—"}</Cell>
                  <Cell label="Expected"><ExpectedCell value={order.expectedDelivery} /></Cell>
                  {/* Final Weight = the per-item receiving-time estimate (individual). */}
                  <Cell label="Final Wg" num>{order.finalWeight?.toFixed(3) ?? "—"}</Cell>
                  {/* Finished/Wastage/Total/Balance: bill-level combined figures shown on every sibling row. */}
                  <Cell label="Finished Wg" num>{agg.finished.toFixed(3)}</Cell>
                  <Cell label="Wastage" num>{agg.wastage.toFixed(3)}</Cell>
                  <Cell label="Total Wg" num>{(agg.finished + agg.wastage).toFixed(3)}</Cell>
                  {/* Given Weight is read-only = original weight from receiving */}
                  <Cell label="Given Wg" num className="font-semibold">{order.weight?.toFixed(3) ?? "0.000"}</Cell>
                  <Cell label="Balance" num className={cn("font-semibold", dueTone(agg.balance))}>{agg.balance.toFixed(3)}</Cell>
                </tr>
              );
            })}
          </tbody>
        </RowsTable>
        <DueKey />
      </ListState>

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
    </section>
  );
}
