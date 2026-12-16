"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, RotateCcw, ArrowUp, MessageSquare } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";
import { useDueFormStore } from "@/lib/stores/due-form-store";
import { apiFetch, readError } from "@/lib/api";
import { checkPayment, describeDue, getOrderCurrentDue } from "@/lib/order-due";
import type { BillOrder } from "@/components/order-bill";

interface Customer { id: string; name: string; phone: string; city: string | null; totalDue: number; lastWhatsAppAlertAt?: string | null; }

function relTime(date: string): string {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
function alertedRecently(date?: string | null): boolean {
  return !!date && (Date.now() - new Date(date).getTime()) / 3600000 < 24;
}
interface DuePayment { id: string; paidAt: string; previousDue: number; amountPaid: number; balanceDue: number; notes: string | null; }
type CustDueOrder = BillOrder & { id: string; orderBalance: number };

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

const TH: React.CSSProperties = {
  padding: "0 12px", height: "34px", textAlign: "left",
  color: "var(--ord-thead-text)", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.06em", textTransform: "uppercase",
  whiteSpace: "nowrap", borderBottom: "1px solid var(--ord-thead-border)",
};

function inputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#2d6a9f";
  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(45,106,159,0.12)";
}
function inputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "var(--ord-border)";
  e.currentTarget.style.boxShadow = "none";
}

/* ─── Due field: white input box, colored number text + direction badge ─── */
function DueBox({ value, selected = true }: { value: number; selected?: boolean }) {
  const { grams, side, color } = describeDue(value);
  const textColor = selected ? color : "#94a3b8";
  const badgeBg = { customer: "#991b1b", shop: "#1e40af", clear: "#16a34a" }[side];
  const badge = { customer: "⚠ Customer owes shop", shop: "↩ Shop owes customer", clear: "✓ Cleared" }[side];
  return (
    <div>
      <div style={{
        background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "6px",
        padding: "10px 14px", fontSize: "15px", fontWeight: 700, width: "100%",
        color: textColor,
      }}>
        {grams}
      </div>
      <span style={{
        display: "inline-block", marginTop: "6px", background: badgeBg, color: "#ffffff",
        borderRadius: "4px", padding: "2px 8px", fontSize: "11px", fontWeight: 600,
      }}>
        {badge}
      </span>
    </div>
  );
}

/* ─── FIX 3: colored pill for payment-history cells ────────────────── */
function HistPill({ value, paid = false, returned = false }: { value: number; paid?: boolean; returned?: boolean }) {
  const { grams, label, color } = describeDue(value);
  const bg = paid ? "#16a34a" : color;
  return (
    <span style={{
      color: "#ffffff", background: bg, borderRadius: "4px",
      padding: "2px 8px", fontWeight: 700, whiteSpace: "nowrap",
    }}>
      {paid ? `${grams}${returned ? " returned" : ""}` : `${grams} ${label}`}
    </span>
  );
}

const schema = z.object({
  customerId: z.string().min(1, "Select a customer"),
  amountPaid: z.number().positive("Amount must be positive"),
  notes: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

export function DueTab() {
  const qc = useQueryClient();

  const { data: allCustomers = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=500");
      return ((await res.json()).data ?? []) as Customer[];
    },
  });

  // FIX 2: dropdown manages BOTH directions (customer owes shop, or shop owes customer);
  // the red summary card still reflects only customers who owe the shop.
  // Also a customer whose bills cancel out to 0 in total: those bills are still open.
  const { data: pendingBills = [] } = useQuery({
    queryKey: ["reports-due-grouped", "pending"],
    queryFn: async () => {
      const res = await apiFetch("/reports/due?filter=pending");
      return ((await res.json()).data ?? []) as { order: { customerId: string } }[];
    },
  });
  const withOpenBills = new Set(pendingBills.map((b) => b.order.customerId));
  const dueCustomers = allCustomers.filter(
    c => describeDue(c.totalDue).side !== "clear" || withOpenBills.has(c.id)
  );
  const oweCustomers = allCustomers.filter(c => c.totalDue > 0);
  const oweTotal  = oweCustomers.reduce((s, c) => s + c.totalDue, 0);

  /* FIX 10: restore in-progress payment form across tab switches (session-only) */
  const persistedRef = useRef(useDueFormStore.getState());
  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: (persistedRef.current.values as FormValues) ?? { customerId: "", amountPaid: 0, notes: "" },
  });

  useEffect(() => {
    const sub = form.watch((v) => useDueFormStore.getState().setValues(v as Record<string, unknown>));
    return () => sub.unsubscribe();
  }, [form]);

  const customerId = useWatch({ control: form.control, name: "customerId" });
  const amountPaid = useWatch({ control: form.control, name: "amountPaid" });

  const selectedCustomer = allCustomers.find(c => c.id === customerId);
  const currentDue  = selectedCustomer?.totalDue ?? 0;

  // BUG 1: which specific order this payment is applied to — now MANDATORY.
  const [applyToOrderId, setApplyToOrderId] = useState("");
  const [orderError, setOrderError] = useState(false);
  const { data: custOrders = [] } = useQuery({
    queryKey: ["customer-due-orders", customerId],
    queryFn: async () => {
      if (!customerId) return [] as CustDueOrder[];
      const res = await apiFetch(`/customers/${customerId}/orders`);
      const json = await res.json();
      return (Array.isArray(json) ? json : json.data ?? []) as CustDueOrder[];
    },
    enabled: !!customerId,
  });
  const outstandingOrders = custOrders
    .filter((o) => ["completed", "delivered"].includes(o.status))
    .map((o) => ({
      id: o.id, tokenNo: o.tokenNo, billNo: o.billNo, ...getOrderCurrentDue([o]),
    }))
    .filter((o) => !o.settled);

  // BUG 1: auto-select when exactly one outstanding order; force a choice otherwise.
  useEffect(() => {
    setOrderError(false);
    if (outstandingOrders.length === 1) setApplyToOrderId(outstandingOrders[0].id);
    else setApplyToOrderId("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId, custOrders]);

  // The picked bill decides the direction (the server checks it again). If the SHOP owes on
  // it, the form switches to "gold returned" mode. Until a bill is picked, go by the total.
  const selectedBill = outstandingOrders.find((o) => o.id === applyToOrderId);
  const check = checkPayment({ totalDue: currentDue, bill: selectedBill?.remaining, amount: amountPaid || 0 });
  const shopOwes = !!customerId && check.returning;

  // Why UPDATE is off. Shown under the button, so it is never a riddle.
  const blocked = !customerId ? "Select a customer"
    : check.problem ?? (!selectedBill ? "Select the order this applies to" : !amountPaid ? "Enter the amount" : null);
  const canSubmit = !blocked;

  const { data: paymentHistory = [], isLoading: histLoading } = useQuery({
    queryKey: ["due-payments", customerId],
    queryFn: async () => {
      if (!customerId) return [];
      const res = await apiFetch(`/due/payment?customerId=${customerId}`);
      return ((await res.json()).data ?? []) as DuePayment[];
    },
    enabled: !!customerId,
  });

  const paymentMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const res = await apiFetch("/due/payment", {
        method: "POST",
        body: JSON.stringify({ ...data, relatedOrderId: applyToOrderId || null, goldReturned: shopOwes }),
      });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as { newTotalDue: number; whatsapp?: "sent" | "failed" | "skipped" | "none"; customerName?: string };
    },
    onSuccess: async (res) => {
      // FIX 3: aggressively refresh so Current Due / Balance Due / history
      // reflect the new balance immediately (no page refresh needed).
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["customers"] }),
        qc.invalidateQueries({ queryKey: ["customers-all"] }),
        qc.invalidateQueries({ queryKey: ["due-payments", customerId] }),
      ]);
      await Promise.all([
        qc.refetchQueries({ queryKey: ["customers"] }),
        qc.refetchQueries({ queryKey: ["due-payments", customerId] }),
      ]);
      // Keep the customer selected; just clear the amount so Current/Balance
      // show the refreshed totalDue from the customers query.
      form.setValue("amountPaid", 0);
      form.setValue("notes", "");
      setApplyToOrderId("");
      qc.invalidateQueries({ queryKey: ["customer-due-orders", customerId] });
      const who = res?.customerName ?? "customer";
      if (res?.whatsapp === "sent") toast.success(`✓ Payment recorded — WhatsApp confirmation sent to ${who}`);
      else if (res?.whatsapp === "failed") toast.success(`Payment recorded — WhatsApp message could not be sent`);
      else if (res?.whatsapp === "skipped") toast.success(`Payment recorded (no phone on file — no WhatsApp sent)`);
      else {
        const { label, grams } = describeDue(res?.newTotalDue ?? 0);
        toast.success(`Payment recorded. New total: ${label} ${grams}g`);
      }
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // FIX 4: preview the Tamil message before sending
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMsg, setPreviewMsg] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);

  const openPreview = async () => {
    // Soft warning to avoid duplicate reminders within 24h (admin can still proceed).
    if (alertedRecently(selectedCustomer?.lastWhatsAppAlertAt)) {
      const ok = window.confirm(
        `This customer was already alerted ${relTime(selectedCustomer!.lastWhatsAppAlertAt!)} ago. Send another reminder anyway?`
      );
      if (!ok) return;
    }
    setPreviewMsg("");
    setPreviewLoading(true);
    setPreviewOpen(true);
    try {
      const res = await fetch("/api/whatsapp/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, preview: true }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to build preview");
      setPreviewMsg(json.message ?? "");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build preview");
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const alertMutation = useMutation({
    mutationFn: async (customMessage?: string) => {
      const res = await fetch("/api/whatsapp/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId, customMessage }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to send");
    },
    onSuccess: () => {
      setPreviewOpen(false);
      qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success(`WhatsApp alert sent to ${selectedCustomer?.name ?? "customer"}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="anim-fade" style={{
      padding: "20px", background: "var(--ord-bg)", minHeight: "100%",
      display: "flex", flexDirection: "column", gap: "16px",
    }}>

      {/* ── FIX 12: Outstanding banner — customers owe shop (full width) ── */}
      <div className="anim-slide-left" style={{
        background: "#dc2626", borderRadius: "10px", padding: "20px 24px",
        position: "relative", opacity: oweTotal > 0 ? 1 : 0.6,
      }}>
        <ArrowUp size={24} style={{ position: "absolute", top: "16px", right: "20px", color: "#ffffff" }} />
        <p style={{
          color: "rgba(255,255,255,0.75)", fontSize: "11px", fontWeight: 700,
          letterSpacing: "0.1em", margin: 0,
        }}>CUSTOMERS OWE SHOP</p>
        <p style={{ color: "#ffffff", fontSize: "32px", fontWeight: 800, lineHeight: 1.1, margin: "8px 0 4px 0" }}>
          {oweTotal.toFixed(3)}
        </p>
        <p style={{ color: "rgba(255,255,255,0.6)", fontSize: "12px", margin: 0 }}>
          {oweTotal > 0 ? `across ${oweCustomers.length} customer${oweCustomers.length !== 1 ? "s" : ""}` : "All clear"}
        </p>
      </div>

      {/* Two-column: form + history */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>

        {/* ── Payment Form ── */}
        <div className="anim-slide-left card-hover" style={{
          background: "var(--ord-card)", borderRadius: "10px",
          border: "1px solid var(--ord-border)",
          overflow: "hidden",
        }}>
          <div style={{
            background: "var(--ord-formhead-bg)", borderBottom: "1px solid var(--ord-border)",
            padding: "14px 20px",
          }}>
            <span style={{
              color: "#2d6a9f", fontSize: "12px", fontWeight: 700,
              letterSpacing: "0.08em",
            }}>RECORD PAYMENT</span>
          </div>
          <div style={{ padding: "20px" }}>
            {shopOwes && (
              <div style={{
                background: "#eff6ff", borderLeft: "4px solid #2563aa", color: "#1e40af",
                padding: "10px 14px", borderRadius: "6px", fontSize: "12px", marginBottom: "14px",
                lineHeight: 1.5,
              }}>
                ℹ Shop owes this customer {describeDue(selectedBill?.remaining ?? currentDue).grams}g{selectedBill ? ` on Bill ${selectedBill.billNo}` : ""}. Use this form to record gold returned to them.
              </div>
            )}
            <Form {...form}>
              <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>

                <FormField control={form.control} name="customerId" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>Name *</label>
                    <FormControl>
                      <Combobox
                        options={dueCustomers.map(c => ({
                          value: c.id,
                          label: `${c.name}${c.city ? ` — ${c.city}` : ""}`,
                          rightLabel: {
                            customer: `↑ ${describeDue(c.totalDue).grams}g owed to shop`,
                            shop: `↓ ${describeDue(c.totalDue).grams}g due from shop`,
                            clear: "0.000g in total, open bills",
                          }[describeDue(c.totalDue).side],
                          rightColor: describeDue(c.totalDue).color,
                        }))}
                        value={field.value}
                        onValueChange={field.onChange}
                        placeholder="Select customer with due..."
                        searchPlaceholder="Search customer..."
                        emptyMessage="No customers with due balance"
                      />
                    </FormControl>
                  </FormItem>
                )} />

                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                  <div><label style={lbl}>Contact No</label>
                    <input readOnly style={inpRo} value={selectedCustomer?.phone ?? ""} /></div>
                  <div><label style={lbl}>Area</label>
                    <input readOnly style={inpRo} value={selectedCustomer?.city ?? ""} /></div>
                </div>

                <div>
                  <label style={lbl}>Current Due (all bills)</label>
                  <DueBox value={currentDue} selected={!!customerId} />
                  {customerId && currentDue > 0 && (
                    <button
                      type="button"
                      onClick={openPreview}
                      disabled={alertMutation.isPending || previewLoading}
                      className="btn-lift"
                      style={{
                        marginTop: "8px", width: "100%", height: "34px",
                        display: "flex", alignItems: "center", justifyContent: "center", gap: "6px",
                        background: "var(--ord-card)", color: "#2d6a9f",
                        border: "1px solid #2d6a9f", borderRadius: "6px",
                        fontSize: "13px", fontWeight: 600,
                        cursor: alertMutation.isPending || previewLoading ? "not-allowed" : "pointer",
                      }}
                    >
                      {alertMutation.isPending || previewLoading
                        ? <Loader2 size={14} className="animate-spin" />
                        : <MessageSquare size={14} />}
                      Send WhatsApp Alert
                    </button>
                  )}
                </div>

                <FormField control={form.control} name="amountPaid" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>{shopOwes ? "Gold Returned to Customer (g) *" : "Update Due (Amount Paying) *"}</label>
                    <FormControl>
                      <DecimalInput style={inp} placeholder="Enter amount" decimals={3}
                        onFocus={inputFocus} onBlur={inputBlur}
                        value={field.value}
                        onChange={(n) => field.onChange(n)} />
                    </FormControl>
                    {check.problem && (
                      <p role="alert" style={{ color: "#dc2626", fontSize: "12px", fontWeight: 600, margin: "4px 0 0" }}>
                        {check.problem}
                      </p>
                    )}
                    {check.warning && (
                      <p style={{ color: "#b45309", fontSize: "12px", margin: "4px 0 0" }}>⚠ {check.warning}</p>
                    )}
                  </FormItem>
                )} />

                {/* BUG 1: apply payment to a specific order — now REQUIRED (no general payment) */}
                {customerId && (
                  <div>
                    <label style={lbl}>Apply payment to order *</label>
                    {outstandingOrders.length === 0 ? (
                      <p style={{ fontSize: "12px", color: "#94a3b8", margin: "2px 0 0" }}>
                        No outstanding orders to apply this payment to.
                      </p>
                    ) : (
                      <select
                        required
                        value={applyToOrderId}
                        onChange={(e) => { setApplyToOrderId(e.target.value); setOrderError(false); }}
                        style={{ ...inp, cursor: "pointer", appearance: "auto", transition: "none" }}
                      >
                        <option value="">— Select an order —</option>
                        {outstandingOrders.map((o) => (
                          <option key={o.id} value={o.id}>
                            Token #{o.tokenNo} — Bill {o.billNo} ({describeDue(o.remaining).label} {describeDue(o.remaining).grams}g)
                          </option>
                        ))}
                      </select>
                    )}
                    {orderError && (
                      <p style={{ color: "#dc2626", fontSize: "12px", margin: "4px 0 0" }}>
                        Please select which order this payment applies to
                      </p>
                    )}
                  </div>
                )}

                <div>
                  <label style={lbl}>Balance Due (all bills)</label>
                  {check.problem
                    ? <p style={{ fontSize: "12px", color: "#94a3b8", margin: "2px 0 0" }}>—</p>
                    : <DueBox value={check.newDue} selected={!!customerId} />}
                </div>

                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>Notes</label>
                    <FormControl>
                      <input style={inp} placeholder="Optional note..."
                        {...field} onFocus={inputFocus} onBlur={inputBlur} />
                    </FormControl>
                  </FormItem>
                )} />

                <div style={{ display: "flex", gap: "8px", paddingTop: "12px", borderTop: "1px solid var(--ord-border)" }}>
                  <button
                    disabled={!canSubmit || paymentMutation.isPending}
                    onClick={form.handleSubmit(v => {
                      if (!applyToOrderId) { setOrderError(true); return; }
                      paymentMutation.mutate(v);
                    })}
                    className="btn-lift"
                    style={{
                      flex: 1,
                      background: !canSubmit ? "#94a3b8" : "#2d6a9f",
                      color: "white", border: "none", height: "36px",
                      borderRadius: "6px", fontSize: "13px", fontWeight: 600,
                      cursor: !canSubmit ? "not-allowed" : "pointer",
                      display: "flex", alignItems: "center", justifyContent: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => { if (canSubmit) e.currentTarget.style.background = "#1e4f7a"; }}
                    onMouseOut={(e) => { if (canSubmit) e.currentTarget.style.background = "#2d6a9f"; }}
                  >
                    {paymentMutation.isPending && <Loader2 size={14} className="animate-spin" />}
                    UPDATE
                  </button>
                  <button
                    onClick={() => { form.reset({ customerId: "", amountPaid: 0, notes: "" }); setApplyToOrderId(""); setOrderError(false); }}
                    className="btn-lift"
                    style={{
                      background: "var(--ord-card)", color: "var(--ord-text-secondary)",
                      border: "1px solid var(--ord-border)", height: "36px",
                      padding: "0 14px", borderRadius: "6px",
                      fontSize: "13px", cursor: "pointer",
                      display: "flex", alignItems: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
                    onMouseOut={(e) => (e.currentTarget.style.background = "var(--ord-card)")}
                  >
                    <RotateCcw size={13} /> CLEAR
                  </button>
                </div>
                {customerId && blocked && !check.problem && (
                  <p style={{ fontSize: "12px", color: "#94a3b8", margin: 0 }}>{blocked}</p>
                )}
              </div>
            </Form>
          </div>
        </div>

        {/* ── Payment History ── */}
        <div className="anim-slide-right card-hover" style={{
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
            }}>
              PAYMENT HISTORY {selectedCustomer ? `— ${selectedCustomer.name} (total of all bills)` : ""}
            </span>
          </div>
          <div style={{ flex: 1, overflowY: "auto" }}>
            {!customerId ? (
              <div style={{
                display: "flex", flexDirection: "column",
                alignItems: "center", justifyContent: "center",
                height: "160px", color: "#94a3b8", gap: "6px",
              }}>
                <p style={{ fontSize: "13px", margin: 0 }}>Select a customer</p>
              </div>
            ) : histLoading ? (
              <div style={{ padding: "12px" }}>
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="shimmer-bar" style={{
                    height: "38px", borderRadius: "4px", marginBottom: "4px",
                  }} />
                ))}
              </div>
            ) : paymentHistory.length === 0 ? (
              <div style={{
                display: "flex", alignItems: "center", justifyContent: "center",
                height: "160px", color: "#94a3b8", fontSize: "13px",
              }}>
                No payment history
              </div>
            ) : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                <thead>
                  <tr style={{ background: "var(--ord-thead-bg)" }}>
                    {["Date", "Prev. Due", "Paid", "Balance", "Notes"].map(h => (
                      <th key={h} style={TH}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paymentHistory.map((p, i) => (
                    <tr key={p.id} style={{
                      background: i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                      borderBottom: "1px solid var(--ord-divider)",
                    }}>
                      <td style={{ padding: "0 12px", height: "38px", whiteSpace: "nowrap", color: "var(--ord-text-secondary)" }}>
                        {format(new Date(p.paidAt), "dd/MM/yy HH:mm")}
                      </td>
                      <td style={{ padding: "0 12px" }}><HistPill value={p.previousDue} /></td>
                      <td style={{ padding: "0 12px" }}><HistPill value={p.amountPaid} paid returned={p.balanceDue > p.previousDue} /></td>
                      <td style={{ padding: "0 12px" }}><HistPill value={p.balanceDue} /></td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{p.notes ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* FIX 4: Tamil message preview before sending */}
      <WhatsAppPreviewDialog
        open={previewOpen}
        onOpenChange={setPreviewOpen}
        message={previewMsg}
        loading={previewLoading}
        sending={alertMutation.isPending}
        onSend={(customMessage) => alertMutation.mutate(customMessage)}
      />
    </div>
  );
}
