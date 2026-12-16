"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save, RotateCcw, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Form, FormField } from "@/components/ui/form";
import { Fact, Field, Notice, PanelHeading, fieldClass } from "@/components/screen-parts";
import { cn } from "@/lib/utils";
import { useCompletedFormStore } from "@/lib/stores/completed-form-store";
import { apiFetch, readError } from "@/lib/api";

interface Order {
  id: string; tokenNo: number; billNo: string; weight: number; finalWeight: number; wastage: number; contactNo: string;
  finishedWeight: number | null; totalWeight: number | null; orderBalance: number;
  customerId: string;
  customer: { id: string; name: string; phone: string; city: string | null; totalDue: number; };
  model: { name: string } | null;
}

const schema = z.object({
  orderId: z.string().min(1, "Select a token"),
  finishedWeight: z.number().min(0),
  wastage: z.number().min(0),
  isRework: z.boolean(),
});
type FormValues = z.infer<typeof schema>;

export function CompletedTab() {
  const qc = useQueryClient();

  /* FIX 10: only orders confirmed in the Processing tab reach the Completed queue */
  const { data: processingOrders = [], isLoading } = useQuery({
    queryKey: ["orders", "processing", "confirmed"],
    queryFn: async () => {
      const res = await apiFetch("/orders/processing?confirmed=true");
      if (!res.ok) throw new Error("Failed to fetch processing orders");
      return ((await res.json()).data ?? []) as Order[];
    },
  });

  /* FIX 10: restore in-progress form across tab switches (session-only) */
  const persistedRef = useRef(useCompletedFormStore.getState());
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: (persistedRef.current.values as FormValues) ?? { orderId: "", finishedWeight: 0, wastage: 0, isRework: false },
  });

  useEffect(() => {
    const sub = form.watch((v) => useCompletedFormStore.getState().setValues(v as Record<string, unknown>));
    return () => sub.unsubscribe();
  }, [form]);

  const groupKey       = useWatch({ control: form.control, name: "orderId" });
  const finishedWeight = useWatch({ control: form.control, name: "finishedWeight" });
  const wastage        = useWatch({ control: form.control, name: "wastage" });

  // PART 4: consolidate multi-item bills — group processing orders by billNo + tokenNo
  // so the dropdown and form show ONE consolidated entry per bill (one gold batch).
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; billNo: string; tokenNo: number; customer: Order["customer"]; items: Order[] }>();
    for (const o of processingOrders) {
      const key = `${o.billNo}-${o.tokenNo}`;
      if (!map.has(key)) map.set(key, { key, billNo: o.billNo, tokenNo: o.tokenNo, customer: o.customer, items: [] });
      map.get(key)!.items.push(o);
    }
    return [...map.values()];
  }, [processingOrders]);

  // FIX 2: shop-owes-customer gold returned on the spot at delivery
  const [goldReturnedAtDelivery, setGoldReturnedAtDelivery] = useState(false);
  // BATCH 3: which of the bill's still-processing items are finishing THIS round.
  const [selectedItemIds, setSelectedItemIds] = useState<Set<string>>(new Set());

  const selectedGroup    = groups.find(g => g.key === groupKey);
  // Weight (Original) is the shared given weight for the whole bill.
  const weightOriginal   = selectedGroup?.items[0]?.weight ?? 0;
  const customerDue = selectedGroup?.customer.totalDue ?? 0;   // + customer owes, - shop owes

  // Full bill (incl. already-completed siblings) — to know the total item count and how
  // much gold prior batches already consumed (for the final bill-level balance preview).
  const { data: billSiblings = [] } = useQuery({
    queryKey: ["bill-group", selectedGroup?.billNo, selectedGroup?.tokenNo],
    queryFn: async () => {
      if (!selectedGroup) return [] as { id: string; status: string; finishedWeight: number | null; wastage: number }[];
      const res = await apiFetch(`/orders/bill-group?billNo=${encodeURIComponent(selectedGroup.billNo)}&tokenNo=${selectedGroup.tokenNo}`);
      if (!res.ok) return [];
      return ((await res.json()).items ?? []) as { id: string; status: string; finishedWeight: number | null; wastage: number }[];
    },
    enabled: !!selectedGroup,
  });

  const selectedItems = selectedGroup ? selectedGroup.items.filter(it => selectedItemIds.has(it.id)) : [];
  const totalFinalWeight = selectedItems.reduce((s, it) => s + it.finalWeight, 0);
  const DONE = ["completed", "delivered"];
  const billTotalCount = billSiblings.length || (selectedGroup?.items.length ?? 0);
  const completedSoFar = billSiblings.filter(s => DONE.includes(s.status)).length;
  const priorConsumed = billSiblings.filter(s => DONE.includes(s.status)).reduce((s, o) => s + (o.finishedWeight ?? 0) + (o.wastage ?? 0), 0);
  const isFinalRound = billTotalCount > 0 && (completedSoFar + selectedItemIds.size) >= billTotalCount;
  const thisRoundTotal = finishedWeight + wastage;
  const totalConsumed = priorConsumed + thisRoundTotal;
  // Bill-level balance — only meaningful (and only applied) on the final round.
  const balance = totalConsumed - weightOriginal;

  type BatchPayload = { orderIds: string[]; finishedWeight: number; wastage: number; isRework: boolean; goldReturnedImmediately: boolean };
  const completeMutation = useMutation({
    mutationFn: async (data: BatchPayload) => {
      const res = await apiFetch(`/orders/complete-batch`, {
        method: "POST",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as { newTotalDue?: number; count?: number; deferred?: boolean; completedCount?: number; totalCount?: number };
    },
    onSuccess: (res, vars) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["bill-group"] });
      const newDue = res?.newTotalDue ?? 0;
      const n = res?.count ?? 1;
      const itemLabel = `${n} item${n === 1 ? "" : "s"}`;
      if (vars.isRework) {
        toast.success(`Sent back to Pending (Rework) — ${itemLabel}`);
      } else if (res?.deferred) {
        toast.success(`Completed ${itemLabel}. ${res.completedCount}/${res.totalCount} done — due will be calculated once all items finish`);
      } else if (vars.goldReturnedImmediately) {
        toast.success(`Bill completed. Excess gold returned at delivery — no due added`);
      } else if (newDue < 0) {
        toast.success(`Bill completed. Shop owes ${Math.abs(newDue).toFixed(3)}g`);
      } else {
        toast.success(`Bill completed. Customer due: ${newDue.toFixed(3)}g`);
      }
      form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false });
      setGoldReturnedAtDelivery(false);
      setSelectedItemIds(new Set());
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Pre-fill the combined Finished/Wastage inputs from the selected items' Receiving-time
  // values: Wastage = sum of each item's receiving wastage estimate; Finished Weight = sum
  // of any already-saved finishedWeight (0/blank if none). Both stay fully editable.
  const prefillFromItems = (items: Order[]) => {
    const wastageSum = items.reduce((s, it) => s + (it.wastage ?? 0), 0);
    const finishedSum = items.reduce((s, it) => s + (it.finishedWeight ?? 0), 0);
    form.setValue("wastage", wastageSum);
    form.setValue("finishedWeight", finishedSum > 0 ? finishedSum : 0);
  };

  // When a bill is picked, select ALL its remaining items by default; the admin can
  // untick the ones not finished this round. Wastage pre-fills from the receiving
  // estimate; the goldsmith adjusts to the actual weighed value.
  const handleTokenChange = (v: string) => {
    const grp = groups.find(g => g.key === v);
    form.setValue("orderId", v);
    const items = grp?.items ?? [];
    setSelectedItemIds(new Set(items.map(it => it.id)));
    prefillFromItems(items);
    setGoldReturnedAtDelivery(false);
  };
  const toggleItem = (id: string) => {
    const n = new Set(selectedItemIds);
    if (n.has(id)) n.delete(id); else n.add(id);
    setSelectedItemIds(n);
    if (selectedGroup) prefillFromItems(selectedGroup.items.filter(it => n.has(it.id)));
  };

  return (
    <section aria-label="Mark as completed" className="max-w-5xl">
      <PanelHeading title="Mark as completed" />
      <Form {...form}>
        {/* Token selector — one consolidated entry per bill/token (multi-item) */}
        <FormField control={form.control} name="orderId" render={({ field }) => (
          <Field label="Token No *" group className="max-w-2xl">
            <Combobox
              label="Token No"
              options={groups.map(g => ({
                value: g.key,
                label: `Bill ${g.billNo} - Token ${g.tokenNo} — ${g.customer.name}${g.customer.city ? ` — ${g.customer.city}` : ""} (${g.items.length} item${g.items.length === 1 ? "" : "s"})`,
              }))}
              value={field.value}
              onValueChange={handleTokenChange}
              placeholder={isLoading ? "Loading..." : "Select token..."}
              searchPlaceholder="Search token or name..."
              emptyMessage="No processing orders"
            />
          </Field>
        )} />

        {/* Filled in from the bill */}
        <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 border-b pb-6 md:grid-cols-3 lg:grid-cols-6">
          <Fact label="Name">{selectedGroup?.customer.name}</Fact>
          <Fact label="Contact No">{selectedGroup?.customer.phone}</Fact>
          <Fact label="Area">{selectedGroup?.customer.city}</Fact>
          <Fact label="Bill progress">{selectedGroup ? `${completedSoFar} of ${billTotalCount} completed` : ""}</Fact>
          <Fact label="Given weight (bill)">{selectedGroup ? weightOriginal.toFixed(3) : "0.000"}</Fact>
          <Fact label="Final wt (selected, est.)">{selectedGroup ? totalFinalWeight.toFixed(3) : "0.000"}</Fact>
        </dl>

        <div className="mt-6 grid items-start gap-x-10 gap-y-6 lg:grid-cols-2">
          <div className="space-y-5">
            {/* Which items finished THIS round — one combined Finished/Wastage applies to
                the ticked items, weighed together. */}
            {selectedGroup && selectedGroup.items.length > 0 && (
              <fieldset>
                <legend className="mb-1 text-[17px] font-semibold">
                  Items finishing this round ({selectedItemIds.size}/{selectedGroup.items.length} selected)
                </legend>
                <div className="divide-y">
                  {selectedGroup.items.map((it) => (
                    <label key={it.id} className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px]">
                      <Checkbox checked={selectedItemIds.has(it.id)} onCheckedChange={() => toggleItem(it.id)} />
                      <span className="flex-1 font-medium">{it.model?.name ?? "—"}</span>
                      <span className="tabular-nums text-muted-foreground">est. {it.finalWeight.toFixed(3)} g</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}

            <div className="grid grid-cols-2 gap-3">
              <FormField control={form.control} name="finishedWeight" render={({ field }) => (
                <Field label="Finished Weight *">
                  <DecimalInput className={fieldClass} placeholder="0.000" decimals={3}
                    value={field.value} onChange={(n) => field.onChange(n)} />
                </Field>
              )} />
              <FormField control={form.control} name="wastage" render={({ field }) => (
                <Field label="Wastage *">
                  <DecimalInput className={fieldClass} placeholder="0.000" decimals={3}
                    value={field.value} onChange={(n) => field.onChange(n)} />
                </Field>
              )} />
              {selectedGroup && (
                <p className="col-span-2 -mt-1 text-sm text-muted-foreground">
                  Wastage is pre-filled from the receiving estimate. Adjust it to the actual weighed value.
                </p>
              )}
            </div>

            {/* Rework */}
            <FormField control={form.control} name="isRework" render={({ field }) => (
              <label className={cn(
                "flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-3 text-[15px] font-medium",
                field.value ? "border-destructive text-destructive" : "border-input"
              )}>
                <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                Rework: send back to Pending
              </label>
            )} />
          </div>

          <div className="space-y-4">
            {/* Calculated — this round's combined total, and the bill's balance */}
            <dl className="rounded-md bg-gold-soft px-5 py-4">
              <div className="flex items-baseline justify-between gap-4">
                <dt className="text-[17px] font-medium">Total weight (this round)</dt>
                <dd className="text-2xl font-semibold tabular-nums text-gold">{thisRoundTotal.toFixed(3)} g</dd>
              </div>
            </dl>
            {/* Balance only when this round finishes the whole bill; otherwise deferred. */}
            {isFinalRound ? (
              <dl className={cn("rounded-md px-5 py-4", balance > 0 ? "bg-gold-soft" : balance < 0 ? "bg-sapphire-soft" : "bg-muted")}>
                <dt className="text-[17px] font-medium">Bill balance (final)</dt>
                <dd className={cn("text-[44px] font-semibold leading-tight tabular-nums", balance > 0 ? "text-gold" : balance < 0 ? "text-sapphire" : "text-foreground")}>
                  {balance.toFixed(3)} g
                </dd>
                <dd className={cn("font-medium", balance > 0 ? "text-gold" : balance < 0 ? "text-sapphire" : "text-foreground")}>
                  {balance > 0
                    ? `Customer owes ${balance.toFixed(3)} g`
                    : balance < 0
                    ? `Shop owes ${Math.abs(balance).toFixed(3)} g`
                    : "Perfect balance"}
                </dd>
              </dl>
            ) : (
              <Notice>
                {completedSoFar + selectedItemIds.size} of {billTotalCount} items completed. The due will be calculated once all items are finished.
              </Notice>
            )}

            {/* Shop owes customer — option to clear on the spot at delivery (final round only) */}
            {selectedGroup && isFinalRound && balance < 0 && (
              <label className="flex cursor-pointer items-start gap-3 rounded-md border border-sapphire px-4 py-3">
                <Checkbox className="mt-1" checked={goldReturnedAtDelivery} onCheckedChange={(c) => setGoldReturnedAtDelivery(!!c)} />
                <span className="text-[15px]">
                  <span className="block font-semibold">Returned to customer at delivery</span>
                  <span className="text-muted-foreground">
                    The shop owes {Math.abs(balance).toFixed(3)} g. Tick this to clear the due automatically.
                  </span>
                </span>
              </label>
            )}

            {/* Customer owes the shop from before: warn only, no input */}
            {selectedGroup && customerDue > 0 && (
              <Notice tone="gold" className="flex gap-3">
                <TriangleAlert aria-hidden className="mt-0.5 h-5 w-5 shrink-0" />
                <p>
                  <strong className="block font-semibold">Outstanding due</strong>
                  This customer owes the shop <strong>{customerDue.toFixed(3)} g</strong> from previous orders. Please collect before delivery.
                </p>
              </Notice>
            )}
          </div>
        </div>

        <div className="mt-6 flex gap-3">
          <Button
            type="button"
            className="min-w-40"
            disabled={!groupKey || selectedItemIds.size === 0 || completeMutation.isPending}
            onClick={form.handleSubmit(v => {
              if (!selectedGroup || selectedItemIds.size === 0) return;
              completeMutation.mutate({
                orderIds: [...selectedItemIds],
                finishedWeight: v.finishedWeight,
                wastage: v.wastage,
                isRework: v.isRework,
                goldReturnedImmediately: goldReturnedAtDelivery && isFinalRound && balance < 0,
              });
            })}
          >
            {completeMutation.isPending ? <Loader2 className="animate-spin" /> : <Save />} Save
          </Button>
          <Button
            type="button" variant="outline"
            onClick={() => { form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false }); setGoldReturnedAtDelivery(false); setSelectedItemIds(new Set()); }}
          >
            <RotateCcw /> Clear
          </Button>
        </div>
      </Form>
    </section>
  );
}
