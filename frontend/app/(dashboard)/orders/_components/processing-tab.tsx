"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, CheckCircle, Printer } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Cell, ListState, PanelHeading, RowsTable, SearchBox } from "@/components/screen-parts";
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
    <section aria-label="Processing orders">
      <PanelHeading title="Processing orders" count={filteredOrders.length}>
        <SearchBox value={searchTerm} onChange={setSearchTerm} />
        <Button className="flex-1 sm:flex-none" onClick={handleConfirm} disabled={selected.size === 0 || confirmMutation.isPending}>
          {confirmMutation.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle />}
          Confirm, move to Completed ({selected.size})
        </Button>
        <Button variant="outline" onClick={() => setTimeout(() => window.print(), 100)}><Printer /> Print</Button>
      </PanelHeading>

      <ListState loading={isLoading} empty={filteredOrders.length === 0} title="No orders in processing" hint="Assign an order to an employee in the Pending tab first">
        <RowsTable cardsBelow={790}>
          <thead>
            <tr>
              <th className="keep">
                <Checkbox
                  aria-label="Select all"
                  checked={selected.size === filteredOrders.length && filteredOrders.length > 0}
                  onCheckedChange={toggleAll}
                />
                <span className="cards-only">Select all</span>
              </th>
              <th>Bill No</th>
              <th>Customer</th>
              <th>Mobile No</th>
              <th>Date</th>
              <th>Model</th>
              <th className="num">Weight</th>
              <th className="num">Final Weight</th>
              <th className="after-num">Employee</th>
            </tr>
          </thead>
          <tbody>
            {filteredOrders.map((order) => {
              const isSel = selected.has(order.id);
              return (
                <tr key={order.id} data-selected={isSel}>
                  <td className="pick"><Checkbox aria-label={`Confirm bill ${order.billNo}`} checked={isSel} onCheckedChange={() => toggle(order.id)} /></td>
                  <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${order.tokenNo}`}>{order.billNo}</Cell>
                  <Cell label="Customer" className="font-medium" sub={order.customer.city ?? "—"}>{order.customer.name}</Cell>
                  <Cell label="Mobile No" className="tabular-nums">{order.customer.phone || "—"}</Cell>
                  <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={format(new Date(order.recDate), "HH:mm")}>{format(new Date(order.recDate), "dd/MM/yy")}</Cell>
                  <Cell label="Model">{order.model?.name ?? "—"}</Cell>
                  <Cell label="Weight" num className="font-semibold text-gold">{formatMeasuredWeight(order.weight)}</Cell>
                  <Cell label="Final Weight" num>{order.finalWeight.toFixed(3)}</Cell>
                  <Cell label="Employee" className="after-num font-medium">{order.employee?.name ?? "Unassigned"}</Cell>
                </tr>
              );
            })}
          </tbody>
        </RowsTable>
      </ListState>

      {/* FIX 8: printable list */}
      <PrintList
        title="Processing Orders"
        headers={["Token", "Customer", "Model", "Weight", "Employee"]}
        rows={filteredOrders.map(o => [
          o.tokenNo, o.customer.name, o.model?.name ?? "-",
          `${formatMeasuredWeight(o.weight)}g`, o.employee?.name ?? "-",
        ])}
      />
    </section>
  );
}
