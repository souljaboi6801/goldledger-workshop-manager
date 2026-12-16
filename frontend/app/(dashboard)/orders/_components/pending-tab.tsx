"use client";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, UserCheck, Printer, Trash2 } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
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
import { Cell, ListState, PanelHeading, RowsTable, SearchBox } from "@/components/screen-parts";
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
    <section aria-label="Pending orders">
      <PanelHeading title="Pending orders" count={filteredOrders.length}>
        <SearchBox value={searchTerm} onChange={setSearchTerm} />
        <Button className="flex-1 sm:flex-none" onClick={() => setConfirmOpen(true)} disabled={selected.size === 0}>
          <UserCheck /> Assign ({selected.size})
        </Button>
        <Button variant="outline" onClick={() => setTimeout(() => window.print(), 100)}><Printer /> Print</Button>
      </PanelHeading>

      <ListState loading={isLoading} empty={filteredOrders.length === 0} title="No pending orders" hint="Add an order in the Receiving tab first">
        <RowsTable cardsBelow={900}>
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
              <th>Mobile</th>
              <th>Date</th>
              <th>Model</th>
              <th className="num">Weight</th>
              <th className="num">Final Wg</th>
              <th className="after-num w-56">Employee</th>
              <th><span className="sr-only">Delete</span></th>
            </tr>
          </thead>
          <tbody>
            {filteredOrders.map((order) => {
              const isSel = selected.has(order.id);
              return (
                <tr key={order.id} data-selected={isSel}>
                  <td className="pick"><Checkbox aria-label={`Select bill ${order.billNo}`} checked={isSel} onCheckedChange={() => toggleSelect(order.id)} /></td>
                  <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${order.tokenNo}`}>{order.billNo}</Cell>
                  <Cell label="Customer" className="font-medium" sub={order.customer.city ?? "—"}>{order.customer.name}</Cell>
                  <Cell label="Mobile" className="tabular-nums">{order.customer.phone || "—"}</Cell>
                  <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={format(new Date(order.recDate), "HH:mm")}>{format(new Date(order.recDate), "dd/MM/yy")}</Cell>
                  <Cell label="Model">{order.model?.name ?? "—"}</Cell>
                  <Cell label="Weight" num className="font-semibold text-gold">{formatMeasuredWeight(order.weight)}</Cell>
                  <Cell label="Final Wg" num>{order.finalWeight.toFixed(3)}</Cell>
                  <Cell label="Employee" className="after-num">
                    <Select
                      value={employeeMap[order.id] ?? ""}
                      onValueChange={(v) => setEmployeeMap(prev => ({ ...prev, [order.id]: v }))}
                    >
                      <SelectTrigger aria-label={`Employee for bill ${order.billNo}`} className="text-[15px]">
                        <SelectValue placeholder="Select employee" />
                      </SelectTrigger>
                      <SelectContent>
                        {employees.map((e: Employee) => (
                          <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </Cell>
                  <td>
                    <Button
                      variant="ghost" size="icon" title="Delete order" aria-label={`Delete order ${order.billNo}`}
                      className="text-muted-foreground hover:text-destructive"
                      onClick={(e) => { e.stopPropagation(); setDeleteTarget(order); }}
                    >
                      <Trash2 />
                    </Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </RowsTable>
      </ListState>

      {/* Confirm Assignment */}
      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="flex max-h-[80vh] max-w-4xl flex-col">
          <DialogHeader>
            <DialogTitle>Confirm assignment</DialogTitle>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <RowsTable cardsBelow={700}>
              <thead>
                <tr>
                  <th>Bill No</th>
                  <th>Customer</th>
                  <th>Mobile</th>
                  <th>Date</th>
                  <th>Model</th>
                  <th className="num">Weight</th>
                  <th>Employee</th>
                </tr>
              </thead>
              <tbody>
                {selectedOrders.map((order: Order) => {
                  const emp = employees.find((e: Employee) => e.id === employeeMap[order.id]);
                  return (
                    <tr key={order.id}>
                      <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${order.tokenNo}`}>{order.billNo}</Cell>
                      <Cell label="Customer" className="font-medium" sub={order.customer.city ?? "—"}>{order.customer.name}</Cell>
                      <Cell label="Mobile" className="tabular-nums">{order.customer.phone || "—"}</Cell>
                      <Cell label="Date" className="tabular-nums">{format(new Date(order.recDate), "dd/MM/yy")}</Cell>
                      <Cell label="Model">{order.model?.name ?? "—"}</Cell>
                      <Cell label="Weight" num className="font-semibold text-gold">{formatMeasuredWeight(order.weight)}</Cell>
                      <Cell label="Employee">
                        {emp ? <span className="font-semibold">{emp.name}</span> : <span className="font-medium text-destructive">Unassigned</span>}
                      </Cell>
                    </tr>
                  );
                })}
              </tbody>
            </RowsTable>
          </div>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Cancel</Button>
            <Button onClick={handleConfirmAssign} disabled={assignMutation.isPending}>
              {assignMutation.isPending && <Loader2 className="animate-spin" />} Confirm assign
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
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
              className={buttonVariants({ variant: "destructive" })}
            >
              {deleteMutation.isPending && <Loader2 className="animate-spin" />} Delete Order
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
    </section>
  );
}
