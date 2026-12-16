"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save, RotateCcw, TriangleAlert } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";
import { useCompletedFormStore } from "@/lib/stores/completed-form-store";
import { apiFetch, readError } from "@/lib/api";

interface Order {
  id: string; tokenNo: number; billNo: string; weight: number; finalWeight: number; wastage: number; contactNo: string;
  finishedWeight: number | null; totalWeight: number | null; orderBalance: number;
  customerId: string;
  customer: { id: string; name: string; phone: string; city: string | null; totalDue: number; };
  model: { name: string } | null;
}

const lbl: React.CSSProperties = {
  display: "block", fontSize: "12px", fontWeight: 500,
  color: "var(--ord-label)", marginBottom: "4px",
};
const inp: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px solid var(--ord-border)", background: "var(--ord-input-bg)",
  padding: "0 12px", fontSize: "13px", color: "var(--ord-text)", outline: "none",
};
const inpRo: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px dashed var(--ord-ro-border)", background: "var(--ord-ro-bg)",
  padding: "0 12px", fontSize: "13px", color: "var(--ord-ro-text)", cursor: "default", outline: "none",
};

function inputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "var(--c-primary)";
  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(45,106,159,0.12)";
}
function inputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "var(--ord-border)";
  e.currentTarget.style.boxShadow = "none";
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
    <div className="anim-fade" style={{
      padding: "20px", background: "var(--ord-bg)", minHeight: "100%",
      display: "flex", justifyContent: "center",
    }}>
      <div style={{ width: "100%", maxWidth: "600px" }}>
        <div className="anim-scale card-hover" style={{
          background: "var(--ord-card)", borderRadius: "10px",
          border: "1px solid var(--ord-border)",
          overflow: "hidden",
        }}>

          {/* Header */}
          <div style={{
            background: "var(--ord-formhead-bg)", borderBottom: "1px solid var(--ord-border)",
            padding: "14px 24px",
          }}>
            <span style={{
              color: "var(--c-primary)", fontSize: "13px", fontWeight: 700,
              letterSpacing: "0.08em",
            }}>MARK AS COMPLETED</span>
          </div>

          <div style={{ padding: "24px" }}>
            <Form {...form}>
              <div style={{ display: "flex", flexDirection: "column", gap: "16px" }}>

                {/* Token selector — one consolidated entry per bill/token (multi-item) */}
                <FormField control={form.control} name="orderId" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>Token No *</label>
                    <FormControl>
                      <Combobox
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
                    </FormControl>
                  </FormItem>
                )} />

                {/* Auto-filled */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div><label style={lbl}>Name</label>
                    <input readOnly style={inpRo} value={selectedGroup?.customer.name ?? ""} /></div>
                  <div><label style={lbl}>Contact No</label>
                    <input readOnly style={inpRo} value={selectedGroup?.customer.phone ?? ""} /></div>
                  <div><label style={lbl}>Area</label>
                    <input readOnly style={inpRo} value={selectedGroup?.customer.city ?? ""} /></div>
                  <div><label style={lbl}>Bill Progress</label>
                    <input readOnly style={inpRo} value={selectedGroup ? `${completedSoFar} of ${billTotalCount} completed` : ""} /></div>
                  <div><label style={lbl}>Given Weight (Bill)</label>
                    <input readOnly style={inpRo} value={selectedGroup ? weightOriginal.toFixed(3) : "0.000"} /></div>
                  <div><label style={lbl}>Final Wt (selected, est.)</label>
                    <input readOnly style={inpRo} value={selectedGroup ? totalFinalWeight.toFixed(3) : "0.000"} /></div>
                </div>

                {/* BATCH 3: pick which items finished THIS round — one combined Finished/
                    Wastage applies to the ticked items, weighed together. */}
                {selectedGroup && selectedGroup.items.length > 0 && (
                  <div style={{
                    background: "var(--ord-bg)", border: "1px solid var(--ord-border)",
                    borderRadius: "8px", padding: "12px 14px",
                  }}>
                    <p style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "var(--c-primary)", margin: "0 0 8px 0" }}>
                      ITEMS FINISHING THIS ROUND ({selectedItemIds.size}/{selectedGroup.items.length} selected)
                    </p>
                    {selectedGroup.items.map((it) => (
                      <label key={it.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px", fontSize: "12px", color: "var(--ord-text-secondary)", padding: "3px 0", cursor: "pointer" }}>
                        <span style={{ display: "inline-flex", alignItems: "center", gap: "8px" }}>
                          <Checkbox checked={selectedItemIds.has(it.id)} onCheckedChange={() => toggleItem(it.id)} />
                          {it.model?.name ?? "—"}
                        </span>
                        <span>est. {it.finalWeight.toFixed(3)}g</span>
                      </label>
                    ))}
                  </div>
                )}

                {/* Manual inputs */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <FormField control={form.control} name="finishedWeight" render={({ field }) => (
                    <FormItem>
                      <label style={lbl}>Finished Weight *</label>
                      <FormControl>
                        <DecimalInput style={inp} placeholder="0.000" decimals={3}
                          onFocus={inputFocus} onBlur={inputBlur}
                          value={field.value}
                          onChange={(n) => field.onChange(n)} />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="wastage" render={({ field }) => (
                    <FormItem>
                      <label style={lbl}>Wastage *</label>
                      <FormControl>
                        <DecimalInput style={inp} placeholder="0.000" decimals={3}
                          onFocus={inputFocus} onBlur={inputBlur}
                          value={field.value}
                          onChange={(n) => field.onChange(n)} />
                      </FormControl>
                      {selectedGroup && (
                        <p style={{ color: "#94a3b8", fontSize: "11px", margin: "4px 0 0 0" }}>
                          Pre-filled from receiving estimate — adjust to actual weighed value.
                        </p>
                      )}
                    </FormItem>
                  )} />

                  {/* Calculated — this round's combined total */}
                  <div>
                    <label style={lbl}>Total Weight (this round)</label>
                    <input readOnly value={thisRoundTotal.toFixed(3)}
                      style={{
                        height: "36px", width: "100%", borderRadius: "6px",
                        border: "1px solid var(--ord-calc-border)", background: "var(--ord-calc-bg)",
                        padding: "0 12px", fontSize: "13px", fontWeight: 700,
                        color: "var(--ord-calc-text)", cursor: "default", outline: "none",
                      }} />
                  </div>
                  {/* Balance only when this round finishes the whole bill; otherwise deferred. */}
                  {isFinalRound ? (
                    <div>
                      <label style={lbl}>Bill Balance (final)</label>
                      <input readOnly value={balance.toFixed(3)}
                        style={{
                          height: "36px", width: "100%", borderRadius: "6px",
                          border: `1px solid ${balance > 0 ? "#fecaca" : balance < 0 ? "#bfdbfe" : "#bbf7d0"}`,
                          background: balance > 0 ? "#fef2f2" : balance < 0 ? "#eff6ff" : "#f0fdf4",
                          padding: "0 12px", fontSize: "13px", fontWeight: 700,
                          color: balance > 0 ? "#dc2626" : balance < 0 ? "#2563aa" : "#16a34a",
                          cursor: "default", outline: "none",
                        }} />
                      <p style={{
                        fontSize: "11px", margin: "4px 0 0 0",
                        color: balance > 0 ? "#dc2626" : balance < 0 ? "#2563aa" : "#16a34a",
                      }}>
                        {balance > 0
                          ? `Customer owes ${balance.toFixed(3)}g`
                          : balance < 0
                          ? `Shop owes ${Math.abs(balance).toFixed(3)}g`
                          : "Perfect balance"}
                      </p>
                    </div>
                  ) : (
                    <div style={{ display: "flex", alignItems: "flex-end" }}>
                      <p style={{ fontSize: "11px", color: "#b45309", margin: 0, padding: "8px 0" }}>
                        {completedSoFar + selectedItemIds.size} of {billTotalCount} items completed — due will be calculated once all items are finished.
                      </p>
                    </div>
                  )}
                </div>

                {/* FIX 2: shop owes customer — option to clear on the spot at delivery (final round only) */}
                {selectedGroup && isFinalRound && balance < 0 && (
                  <div style={{
                    background: "#eff6ff", border: "1px solid #bfdbfe",
                    borderLeft: "4px solid #2563aa", borderRadius: "6px",
                    padding: "12px 16px", marginTop: "10px",
                  }}>
                    <p style={{ color: "#1e40af", fontSize: "13px", fontWeight: 600, margin: "0 0 8px 0" }}>
                      Shop owes customer: {Math.abs(balance).toFixed(3)}g
                    </p>
                    <label style={{ display: "flex", alignItems: "flex-start", gap: "10px", cursor: "pointer" }}>
                      <Checkbox checked={goldReturnedAtDelivery} onCheckedChange={(c) => setGoldReturnedAtDelivery(!!c)} />
                      <span style={{ color: "#1e40af", fontSize: "13px" }}>
                        Returned to customer at delivery
                        <span style={{ display: "block", color: "#3b6fb0", fontSize: "11px" }}>
                          (this clears the due automatically)
                        </span>
                      </span>
                    </label>
                  </div>
                )}

                {/* SCENARIO A — customer owes the shop: warn only, no input */}
                {selectedGroup && customerDue > 0 && (
                  <div style={{
                    background: "#fef9c3", border: "1px solid #fde047",
                    borderLeft: "4px solid #d97706", borderRadius: "6px",
                    padding: "14px 16px",
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "4px" }}>
                      <TriangleAlert size={16} color="#d97706" />
                      <span style={{ fontWeight: 700, color: "#92400e", fontSize: "13px" }}>
                        Outstanding Due Alert
                      </span>
                    </div>
                    <p style={{ color: "#92400e", fontSize: "13px", margin: 0 }}>
                      This customer owes the shop <strong>{customerDue.toFixed(3)}g</strong> from
                      previous orders. Please collect before delivery.
                    </p>
                  </div>
                )}

                {/* Rework */}
                <FormField control={form.control} name="isRework" render={({ field }) => (
                  <FormItem>
                    <div style={{
                      background: "#fff7ed", border: "1px solid #fed7aa",
                      borderRadius: "6px", padding: "10px 14px",
                      display: "flex", alignItems: "center", gap: "10px",
                    }}>
                      <FormControl>
                        <Checkbox checked={field.value} onCheckedChange={field.onChange}
                          className="border-orange-400 data-[state=checked]:bg-orange-500" />
                      </FormControl>
                      <label style={{
                        fontSize: "13px", fontWeight: 500,
                        color: "#c2410c", cursor: "pointer",
                      }}>
                        Rework — send back to Pending
                      </label>
                    </div>
                  </FormItem>
                )} />

                {/* Buttons */}
                <div style={{
                  display: "flex", gap: "8px", paddingTop: "12px",
                  borderTop: "1px solid var(--ord-border)",
                }}>
                  <button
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
                    className="btn-lift"
                    style={{
                      background: (!groupKey || selectedItemIds.size === 0) ? "#94a3b8" : "var(--c-primary)",
                      color: "white", border: "none", height: "36px",
                      padding: "0 18px", borderRadius: "6px",
                      fontSize: "13px", fontWeight: 600,
                      cursor: (!groupKey || selectedItemIds.size === 0) ? "not-allowed" : "pointer",
                      display: "flex", alignItems: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => { if (groupKey && selectedItemIds.size > 0) e.currentTarget.style.background = "var(--c-primary-dark)"; }}
                    onMouseOut={(e) => { if (groupKey && selectedItemIds.size > 0) e.currentTarget.style.background = "var(--c-primary)"; }}
                  >
                    {completeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    SAVE
                  </button>
                  <button
                    onClick={() => { form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false }); setGoldReturnedAtDelivery(false); setSelectedItemIds(new Set()); }}
                    className="btn-lift"
                    style={{
                      background: "var(--ord-card)", color: "var(--ord-text-secondary)",
                      border: "1px solid var(--ord-border)", height: "36px", padding: "0 16px",
                      borderRadius: "6px", fontSize: "13px", fontWeight: 500,
                      cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
                    onMouseOut={(e) => (e.currentTarget.style.background = "var(--ord-card)")}
                  >
                    <RotateCcw size={13} /> CLEAR
                  </button>
                </div>
              </div>
            </Form>
          </div>
        </div>
      </div>
    </div>
  );
}
