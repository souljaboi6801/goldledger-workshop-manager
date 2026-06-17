"use client";

import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, RotateCcw, ArrowUp, ArrowDown, MessageSquare } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";

interface Customer { id: string; name: string; phone: string; city: string | null; totalDue: number; }
interface DuePayment { id: string; paidAt: string; previousDue: number; amountPaid: number; balanceDue: number; notes: string | null; }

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
  const pos = value > 0, neg = value < 0;
  const textColor = !selected ? "#94a3b8" : pos ? "#dc2626" : neg ? "#2563aa" : "#16a34a";
  const badgeBg = pos ? "#991b1b" : neg ? "#1e40af" : "#16a34a";
  const badge = pos ? "⚠ Customer owes shop" : neg ? "↩ Shop owes customer" : "✓ Cleared";
  return (
    <div>
      <div style={{
        background: "#ffffff", border: "1px solid #e2e8f0", borderRadius: "6px",
        padding: "10px 14px", fontSize: "15px", fontWeight: 700, width: "100%",
        color: textColor,
      }}>
        {Math.abs(value).toFixed(3)}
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
function HistPill({ value, paid = false }: { value: number; paid?: boolean }) {
  const bg = paid ? "#16a34a" : value > 0 ? "#dc2626" : value < 0 ? "#2563aa" : "#16a34a";
  return (
    <span style={{
      color: "#ffffff", background: bg, borderRadius: "4px",
      padding: "2px 8px", fontWeight: 700,
    }}>
      {Math.abs(value).toFixed(3)}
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
      const res = await fetch("/api/customers?pageSize=500");
      return ((await res.json()).data ?? []) as Customer[];
    },
  });

  // FIX 5: include both positive (customer owes) and negative (shop owes) dues
  const dueCustomers = allCustomers.filter(c => c.totalDue !== 0);
  // FIX 2: split totals
  const oweCustomers     = allCustomers.filter(c => c.totalDue > 0);
  const shopOwesCustomers = allCustomers.filter(c => c.totalDue < 0);
  const oweTotal  = oweCustomers.reduce((s, c) => s + c.totalDue, 0);
  const shopTotal = shopOwesCustomers.reduce((s, c) => s + Math.abs(c.totalDue), 0);

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { customerId: "", amountPaid: 0, notes: "" },
  });

  const customerId = useWatch({ control: form.control, name: "customerId" });
  const amountPaid = useWatch({ control: form.control, name: "amountPaid" });

  const selectedCustomer = allCustomers.find(c => c.id === customerId);
  const currentDue  = selectedCustomer?.totalDue ?? 0;
  // Negative balance means the shop owes the customer.
  const balanceDue  = currentDue - (amountPaid || 0);

  const { data: paymentHistory = [], isLoading: histLoading } = useQuery({
    queryKey: ["due-payments", customerId],
    queryFn: async () => {
      if (!customerId) return [];
      const res = await fetch(`/api/due/payment?customerId=${customerId}`);
      return ((await res.json()).data ?? []) as DuePayment[];
    },
    enabled: !!customerId,
  });

  const paymentMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const res = await fetch("/api/due/payment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
      return (await res.json()) as { newTotalDue: number };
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
      toast.success(`Payment recorded. New balance: ${(res?.newTotalDue ?? 0).toFixed(3)}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // FIX 4: preview the Tamil message before sending
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewMsg, setPreviewMsg] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);

  const openPreview = async () => {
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
      toast.success(`WhatsApp alert sent to ${selectedCustomer?.name ?? "customer"}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="anim-fade" style={{
      padding: "20px", background: "var(--ord-bg)", minHeight: "100%",
      display: "flex", flexDirection: "column", gap: "16px",
    }}>

      {/* ── FIX 2: Split Outstanding Banner ── */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>
        {/* Customers owe shop */}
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

        {/* Shop owes customers */}
        <div className="anim-slide-right" style={{
          background: "#2563aa", borderRadius: "10px", padding: "20px 24px",
          position: "relative", opacity: shopTotal > 0 ? 1 : 0.6,
        }}>
          <ArrowDown size={24} style={{ position: "absolute", top: "16px", right: "20px", color: "#ffffff" }} />
          <p style={{
            color: "rgba(255,255,255,0.75)", fontSize: "11px", fontWeight: 700,
            letterSpacing: "0.1em", margin: 0,
          }}>SHOP OWES CUSTOMERS</p>
          <p style={{ color: "#ffffff", fontSize: "32px", fontWeight: 800, lineHeight: 1.1, margin: "8px 0 4px 0" }}>
            {shopTotal.toFixed(3)}
          </p>
          <p style={{ color: "rgba(255,255,255,0.6)", fontSize: "12px", margin: 0 }}>
            {shopTotal > 0 ? `across ${shopOwesCustomers.length} customer${shopOwesCustomers.length !== 1 ? "s" : ""}` : "All clear"}
          </p>
        </div>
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
                          rightLabel: `${c.totalDue > 0 ? "↑" : "↓"} ${Math.abs(c.totalDue).toFixed(3)}g`,
                          rightColor: c.totalDue > 0 ? "#dc2626" : "#2563aa",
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
                  <label style={lbl}>Current Due</label>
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
                    <label style={lbl}>Update Due (Amount Paying) *</label>
                    <FormControl>
                      <DecimalInput style={inp} placeholder="Enter amount"
                        onFocus={inputFocus} onBlur={inputBlur}
                        value={field.value}
                        onChange={(n) => field.onChange(n)} />
                    </FormControl>
                  </FormItem>
                )} />

                <div>
                  <label style={lbl}>Balance Due</label>
                  <DueBox value={balanceDue} selected={!!customerId} />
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
                    disabled={!customerId || paymentMutation.isPending}
                    onClick={form.handleSubmit(v => paymentMutation.mutate(v))}
                    className="btn-lift"
                    style={{
                      flex: 1,
                      background: !customerId ? "#94a3b8" : "#2d6a9f",
                      color: "white", border: "none", height: "36px",
                      borderRadius: "6px", fontSize: "13px", fontWeight: 600,
                      cursor: !customerId ? "not-allowed" : "pointer",
                      display: "flex", alignItems: "center", justifyContent: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => { if (customerId) e.currentTarget.style.background = "#1e4f7a"; }}
                    onMouseOut={(e) => { if (customerId) e.currentTarget.style.background = "#2d6a9f"; }}
                  >
                    {paymentMutation.isPending && <Loader2 size={14} className="animate-spin" />}
                    UPDATE
                  </button>
                  <button
                    onClick={() => form.reset({ customerId: "", amountPaid: 0, notes: "" })}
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
              PAYMENT HISTORY {selectedCustomer ? `— ${selectedCustomer.name}` : ""}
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
                      <td style={{ padding: "0 12px" }}><HistPill value={p.amountPaid} paid /></td>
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
