"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save, RotateCcw, TriangleAlert, Info } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";

interface Order {
  id: string; tokenNo: number; weight: number; finalWeight: number; contactNo: string;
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

  const { data: processingOrders = [], isLoading } = useQuery({
    queryKey: ["orders", "processing"],
    queryFn: async () => {
      const res = await fetch("/api/orders/processing");
      if (!res.ok) throw new Error("Failed to fetch processing orders");
      return ((await res.json()).data ?? []) as Order[];
    },
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { orderId: "", finishedWeight: 0, wastage: 0, isRework: false },
  });

  // Shop-credit to apply (Scenario B only). Kept as a string for free decimal entry.
  const [applyFromDue, setApplyFromDue] = useState("");

  const orderId        = useWatch({ control: form.control, name: "orderId" });
  const finishedWeight = useWatch({ control: form.control, name: "finishedWeight" });
  const wastage        = useWatch({ control: form.control, name: "wastage" });

  const selected    = processingOrders.find(o => o.id === orderId);
  const totalWeight = finishedWeight + wastage;
  // Balance is measured against the actual gold received (Final Weight),
  // NOT the original weight derived from the touch formulas.
  const balance     = totalWeight - (selected?.finalWeight ?? 0);
  const customerDue = selected?.customer.totalDue ?? 0;   // + customer owes, - shop owes
  const maxCredit   = Math.abs(customerDue);              // applicable shop credit (Scenario B)

  const completeMutation = useMutation({
    mutationFn: async (data: FormValues & { applied: number }) => {
      const res = await fetch(`/api/orders/${data.orderId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          finishedWeight: data.finishedWeight,
          wastage: data.wastage,
          isRework: data.isRework,
          applyFromDue: data.applied,
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
      return (await res.json()) as { newTotalDue?: number };
    },
    onSuccess: (res, vars) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      const newDue = res?.newTotalDue ?? 0;
      if (vars.isRework) {
        toast.success("Sent back to Pending (Rework)");
      } else if (vars.applied > 0) {
        toast.success(`Order completed. ${vars.applied.toFixed(3)}g credit applied. New balance: ${newDue.toFixed(3)}g`);
      } else if (newDue < 0) {
        toast.success(`Order completed. Shop still owes ${Math.abs(newDue).toFixed(3)}g`);
      } else {
        toast.success(`Order completed. Customer due: ${newDue.toFixed(3)}g`);
      }
      form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false });
      setApplyFromDue("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // Reset applied credit + weights when a different token is picked (handled in onValueChange).
  const handleTokenChange = (v: string) => {
    form.setValue("orderId", v);
    setApplyFromDue("");
    form.setValue("finishedWeight", 0);
    form.setValue("wastage", 0);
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

                {/* Token selector */}
                <FormField control={form.control} name="orderId" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>Token No *</label>
                    <FormControl>
                      <Combobox
                        options={processingOrders.map(o => ({
                          value: o.id,
                          label: `${o.tokenNo} — ${o.customer.name}${o.customer.city ? ` — ${o.customer.city}` : ""}`,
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
                    <input readOnly style={inpRo} value={selected?.customer.name ?? ""} /></div>
                  <div><label style={lbl}>Contact No</label>
                    <input readOnly style={inpRo} value={selected?.customer.phone ?? ""} /></div>
                  <div><label style={lbl}>Area</label>
                    <input readOnly style={inpRo} value={selected?.customer.city ?? ""} /></div>
                  <div><label style={lbl}>Model</label>
                    <input readOnly style={inpRo} value={selected?.model?.name ?? ""} /></div>
                  <div><label style={lbl}>Weight (Original)</label>
                    <input readOnly style={inpRo} value={selected?.weight.toFixed(3) ?? "0.000"} /></div>
                  <div><label style={lbl}>Final Weight (Recv)</label>
                    <input readOnly style={inpRo} value={selected?.finalWeight.toFixed(3) ?? "0.000"} /></div>
                </div>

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

                {/* SCENARIO A — customer owes the shop: warn only, no input */}
                {selected && customerDue > 0 && (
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

                {/* SCENARIO B — shop owes the customer: offer to apply the credit */}
                {selected && customerDue < 0 && (
                  <div style={{
                    background: "#eff6ff", border: "1px solid #bfdbfe",
                    borderLeft: "4px solid #2563aa", borderRadius: "6px",
                    padding: "14px 16px",
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" }}>
                      <Info size={16} color="#2563aa" />
                      <span style={{ fontWeight: 700, color: "#1e40af", fontSize: "13px" }}>
                        Shop Owes This Customer
                      </span>
                    </div>
                    <p style={{ color: "#1e40af", fontSize: "13px", marginBottom: "12px", marginTop: 0 }}>
                      Shop owes customer <strong>{maxCredit.toFixed(3)}g</strong>. You can apply this
                      credit to reduce the current order&apos;s weight.
                    </p>

                    <label style={{ fontSize: "12px", color: "#1e40af", fontWeight: 600, display: "block", marginBottom: "6px" }}>
                      Apply shop due credit (grams)
                    </label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={applyFromDue}
                      onChange={(e) => {
                        const raw = e.target.value.replace(/[^0-9.]/g, "");
                        if (raw !== "" && parseFloat(raw) > maxCredit) {
                          setApplyFromDue(maxCredit.toFixed(3));
                        } else {
                          setApplyFromDue(raw);
                        }
                      }}
                      placeholder="0.000"
                      style={{
                        width: "100%", padding: "8px 12px",
                        border: "1px solid #bfdbfe", borderRadius: "6px",
                        fontSize: "13px", background: "white", color: "#0f172a", outline: "none",
                      }}
                    />
                    <p style={{ fontSize: "11px", color: "#6b7280", marginTop: "4px", marginBottom: 0 }}>
                      Max: {maxCredit.toFixed(3)}g · This will reduce what the shop owes the customer
                    </p>

                    {(parseFloat(applyFromDue) || 0) > 0 && (
                      <div style={{
                        marginTop: "10px", padding: "8px 12px",
                        background: "#dbeafe", borderRadius: "4px",
                        fontSize: "12px", color: "#1e40af", fontWeight: 500,
                      }}>
                        After applying: Shop will still owe {(maxCredit - (parseFloat(applyFromDue) || 0)).toFixed(3)}g
                      </div>
                    )}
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
                    disabled={!orderId || completeMutation.isPending}
                    onClick={form.handleSubmit(v => completeMutation.mutate({ ...v, applied: parseFloat(applyFromDue) || 0 }))}
                    className="btn-lift"
                    style={{
                      background: !orderId ? "#94a3b8" : "#2d6a9f",
                      color: "white", border: "none", height: "36px",
                      padding: "0 18px", borderRadius: "6px",
                      fontSize: "13px", fontWeight: 600,
                      cursor: !orderId ? "not-allowed" : "pointer",
                      display: "flex", alignItems: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => { if (orderId) e.currentTarget.style.background = "#1e4f7a"; }}
                    onMouseOut={(e) => { if (orderId) e.currentTarget.style.background = "#2d6a9f"; }}
                  >
                    {completeMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                    SAVE
                  </button>
                  <button
                    onClick={() => { form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false }); setApplyFromDue(""); }}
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
