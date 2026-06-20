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
  e.currentTarget.style.borderColor = "#2d6a9f";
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
      const res = await fetch("/api/orders/processing?confirmed=true");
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

  const selectedGroup    = groups.find(g => g.key === groupKey);
  // Weight (Original) is identical across items (locked at receiving), so take the first.
  const weightOriginal   = selectedGroup?.items[0]?.weight ?? 0;
  const totalFinalWeight = selectedGroup?.items.reduce((s, it) => s + it.finalWeight, 0) ?? 0;
  const totalWeight = finishedWeight + wastage;
  // Balance is measured against the original (touch-derived) Weight.
  const balance     = totalWeight - weightOriginal;
  const customerDue = selectedGroup?.customer.totalDue ?? 0;   // + customer owes, - shop owes

  // FIX 2: shop-owes-customer gold returned on the spot at delivery
  const [goldReturnedAtDelivery, setGoldReturnedAtDelivery] = useState(false);

  type BatchPayload = { billNo: string; tokenNo: number; finishedWeight: number; wastage: number; isRework: boolean; goldReturnedImmediately: boolean };
  const completeMutation = useMutation({
    mutationFn: async (data: BatchPayload) => {
      const res = await fetch(`/api/orders/complete-batch`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
      return (await res.json()) as { newTotalDue?: number; count?: number };
    },
    onSuccess: (res, vars) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      const newDue = res?.newTotalDue ?? 0;
      const n = res?.count ?? 1;
      const itemLabel = `${n} item${n === 1 ? "" : "s"}`;
      if (vars.isRework) {
        toast.success(`Sent back to Pending (Rework) — ${itemLabel}`);
      } else if (vars.goldReturnedImmediately) {
        toast.success(`Completed ${itemLabel}. Excess gold returned at delivery — no due added`);
      } else if (newDue < 0) {
        toast.success(`Completed ${itemLabel}. Shop owes ${Math.abs(newDue).toFixed(3)}g`);
      } else {
        toast.success(`Completed ${itemLabel}. Customer due: ${newDue.toFixed(3)}g`);
      }
      form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false });
      setGoldReturnedAtDelivery(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // When a token is picked, pre-fill from the batch's SAVED data (first item carries
  // the consolidated completion figures). Both stay editable.
  const handleTokenChange = (v: string) => {
    const grp = groups.find(g => g.key === v);
    const first = grp?.items[0];
    form.setValue("orderId", v);
    form.setValue("finishedWeight", first?.finishedWeight ?? 0);
    form.setValue("wastage", first?.wastage ?? 0);
    setGoldReturnedAtDelivery(false);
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
              color: "#2d6a9f", fontSize: "13px", fontWeight: 700,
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
                  <div><label style={lbl}>Items</label>
                    <input readOnly style={inpRo} value={selectedGroup ? `${selectedGroup.items.length} item${selectedGroup.items.length === 1 ? "" : "s"}` : ""} /></div>
                  <div><label style={lbl}>Weight (Original)</label>
                    <input readOnly style={inpRo} value={selectedGroup ? weightOriginal.toFixed(3) : "0.000"} /></div>
                  <div><label style={lbl}>Final Weight (Recv)</label>
                    <input readOnly style={inpRo} value={selectedGroup ? totalFinalWeight.toFixed(3) : "0.000"} /></div>
                </div>

                {/* PART 4: breakdown of items included in this consolidated order */}
                {selectedGroup && selectedGroup.items.length > 0 && (
                  <div style={{
                    background: "var(--ord-bg)", border: "1px solid var(--ord-border)",
                    borderRadius: "8px", padding: "12px 14px",
                  }}>
                    <p style={{ fontSize: "11px", fontWeight: 700, letterSpacing: "0.06em", color: "#2d6a9f", margin: "0 0 8px 0" }}>
                      ITEMS IN THIS ORDER
                    </p>
                    {selectedGroup.items.map((it, i) => (
                      <div key={it.id} style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", color: "var(--ord-text-secondary)", padding: "2px 0" }}>
                        <span>{i + 1}. {it.model?.name ?? "—"}</span>
                        <span>Final Wt: {it.finalWeight.toFixed(3)}g</span>
                      </div>
                    ))}
                    <div style={{ display: "flex", justifyContent: "space-between", fontSize: "12px", fontWeight: 700, color: "var(--ord-text)", borderTop: "1px solid var(--ord-border)", marginTop: "6px", paddingTop: "6px" }}>
                      <span>Combined Final Weight:</span>
                      <span>{totalFinalWeight.toFixed(3)}g</span>
                    </div>
                  </div>
                )}

                {/* Manual inputs */}
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <FormField control={form.control} name="finishedWeight" render={({ field }) => (
                    <FormItem>
                      <label style={lbl}>Finished Weight *</label>
                      <FormControl>
                        <DecimalInput style={inp} placeholder="0.000"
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
                        <DecimalInput style={inp} placeholder="0.000"
                          onFocus={inputFocus} onBlur={inputBlur}
                          value={field.value}
                          onChange={(n) => field.onChange(n)} />
                      </FormControl>
                      {selectedGroup && (
                        <p style={{ color: "#94a3b8", fontSize: "11px", margin: "4px 0 0 0" }}>
                          Pre-filled from receiving: {(selectedGroup.items[0]?.wastage ?? 0).toFixed(3)}g (editable)
                        </p>
                      )}
                    </FormItem>
                  )} />

                  {/* Calculated */}
                  <div>
                    <label style={lbl}>Total Weight</label>
                    <input readOnly value={totalWeight.toFixed(3)}
                      style={{
                        height: "36px", width: "100%", borderRadius: "6px",
                        border: "1px solid var(--ord-calc-border)", background: "var(--ord-calc-bg)",
                        padding: "0 12px", fontSize: "13px", fontWeight: 700,
                        color: "var(--ord-calc-text)", cursor: "default", outline: "none",
                      }} />
                  </div>
                  <div>
                    <label style={lbl}>Balance</label>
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
                </div>

                {/* FIX 2: shop owes customer — option to clear on the spot at delivery */}
                {selectedGroup && balance < 0 && (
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
                    disabled={!groupKey || completeMutation.isPending}
                    onClick={form.handleSubmit(v => {
                      if (!selectedGroup) return;
                      completeMutation.mutate({
                        billNo: selectedGroup.billNo,
                        tokenNo: selectedGroup.tokenNo,
                        finishedWeight: v.finishedWeight,
                        wastage: v.wastage,
                        isRework: v.isRework,
                        goldReturnedImmediately: goldReturnedAtDelivery && balance < 0,
                      });
                    })}
                    className="btn-lift"
                    style={{
                      background: !groupKey ? "#94a3b8" : "#2d6a9f",
                      color: "white", border: "none", height: "36px",
                      padding: "0 18px", borderRadius: "6px",
                      fontSize: "13px", fontWeight: 600,
                      cursor: !groupKey ? "not-allowed" : "pointer",
                      display: "flex", alignItems: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => { if (groupKey) e.currentTarget.style.background = "#1e4f7a"; }}
                    onMouseOut={(e) => { if (groupKey) e.currentTarget.style.background = "#2d6a9f"; }}
                  >
                    {completeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    SAVE
                  </button>
                  <button
                    onClick={() => { form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false }); setGoldReturnedAtDelivery(false); }}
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
