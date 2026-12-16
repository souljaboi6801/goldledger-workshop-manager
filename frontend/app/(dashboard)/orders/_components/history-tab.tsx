"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Eye, Printer, Download, ChevronRight, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { type BillOrder } from "@/components/order-bill";
import { OrderBillView } from "@/components/order-bill-view";
import { PrintArea } from "@/components/print-area";
import { PrintOrderTable, PRINT_COLUMNS } from "@/components/print-order-table";
import { groupOrdersByBill } from "@/lib/group-orders-by-bill";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { Cell, DueKey, ListState, PanelHeading, RowsTable, SearchBox, StatusBadge, dueTone, fieldClass } from "@/components/screen-parts";
import { cn } from "@/lib/utils";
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
    <section aria-label="Order history">
      <PanelHeading title="Order history" count={groups.length}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search by customer or order..." className="sm:w-64" />
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <input type="date" aria-label="From date" title="From date" value={from} onChange={(e) => setFrom(e.target.value)} className={fieldClass} />
          <span className="text-muted-foreground">to</span>
          <input type="date" aria-label="To date" title="To date" value={to} onChange={(e) => setTo(e.target.value)} className={fieldClass} />
        </div>
        <Button variant="outline" className="flex-1 sm:flex-none" onClick={exportCSV}><Download /> Export CSV</Button>
        <Button variant="outline" className="flex-1 sm:flex-none" onClick={handlePrintAll} disabled={orders.length === 0}>
          <Printer /> Print All History
        </Button>
      </PanelHeading>

      <ListState loading={isLoading} empty={orders.length === 0} title="No completed or delivered orders" hint={search || from || to ? "Try a different search or date" : undefined}>
        <RowsTable compact cardsBelow={980}>
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Customer</th>
              <th>Date</th>
              <th>Model</th>
              <th className="num">Weight</th>
              <th className="num">Final Wg</th>
              <th className="num">Finished Wt</th>
              <th className="num">Wastage</th>
              <th className="num">Total Wt</th>
              <th className="num">Balance</th>
              <th>Status</th>
              <th><span className="sr-only">Action</span></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((grp) => {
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
                  <tr onClick={() => setDetail(p)} className="cursor-pointer">
                    <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${grp.tokenNo}`}>{grp.billNo}</Cell>
                    <Cell label="Customer" className="font-medium" sub={p.customer.city ?? "—"}>{p.customer.name}</Cell>
                    <Cell label="Date" className="whitespace-nowrap tabular-nums">{format(new Date(p.recDate), "dd/MM/yy")}</Cell>
                    <Cell label="Model" sub={p.employee?.name ?? "—"}>
                      {p.model?.name ?? "—"}{multi ? ` +${grp.items.length - 1} more` : ""}
                      {multi && (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={(e) => { e.stopPropagation(); toggle(grp.key); }}
                          title={isOpen ? "Collapse items" : "Expand items"}
                          className="mt-0.5 flex items-center gap-1 whitespace-nowrap rounded-sm bg-muted px-2 py-0.5 text-[13px] font-medium text-accent-foreground outline-none hover:bg-border focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {grp.items.length} items
                          {isOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
                        </button>
                      )}
                    </Cell>
                    <Cell label="Weight" num className="font-semibold text-gold">{formatMeasuredWeight(p.weight)}</Cell>
                    <Cell label="Final Wg" num>{finalSum.toFixed(3)}</Cell>
                    <Cell label="Finished Wt" num>{anyCompleted ? sumFinished.toFixed(3) : "—"}</Cell>
                    <Cell label="Wastage" num>{anyCompleted ? sumWastage.toFixed(3) : "—"}</Cell>
                    <Cell label="Total Wt" num>{anyCompleted ? sumTotalW.toFixed(3) : "—"}</Cell>
                    <Cell label="Balance" num className={cn("font-semibold", dueTone(billBalance))}>{billBalance.toFixed(3)}</Cell>
                    <Cell label="Status"><StatusBadge status={p.status} /></Cell>
                    <td>
                      <div className="flex">
                        <Button variant="ghost" size="icon" title="View bill" aria-label={`View bill ${grp.billNo}`}
                          onClick={(e) => { e.stopPropagation(); setDetail(p); }}>
                          <Eye />
                        </Button>
                        <Button variant="ghost" size="icon" title="Print bill" aria-label={`Print bill ${grp.billNo}`}
                          onClick={(e) => { e.stopPropagation(); setDetail(p); setTimeout(() => window.print(), 150); }}>
                          <Printer />
                        </Button>
                      </div>
                    </td>
                  </tr>
                  {multi && isOpen && grp.items.map((it) => (
                    <tr key={it.id} className="bg-muted">
                      <td /><td /><td />
                      <Cell label="Item"><span className="text-muted-foreground">↳</span> {it.model?.name ?? "—"}</Cell>
                      <Cell label="Weight" num>{formatMeasuredWeight(it.weight)}</Cell>
                      <Cell label="Final Wg" num>{it.finalWeight.toFixed(3)}</Cell>
                      <td colSpan={6} />
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </RowsTable>
        <DueKey />
      </ListState>

      {/* Detail / bill modal */}
      <Dialog open={!!detail} onOpenChange={(open) => !open && setDetail(null)}>
        <DialogContent className="max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Order Bill, Token #{detail?.tokenNo}</DialogTitle>
          </DialogHeader>

          {detail && (
            <div className="max-h-[70vh] overflow-y-auto rounded-md border">
              <OrderBillView billNo={detail.billNo} tokenNo={detail.tokenNo} fallback={orders.filter((o) => o.billNo === detail.billNo && o.tokenNo === detail.tokenNo) as unknown as BillOrder[]} />
            </div>
          )}

          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setDetail(null)}>Close</Button>
            <Button onClick={() => window.print()}><Printer /> Print Bill</Button>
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
    </section>
  );
}
