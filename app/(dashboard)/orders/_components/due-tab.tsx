"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, RotateCcw, RefreshCw, AlertCircle } from "lucide-react";
import { Combobox } from "@/components/ui/combobox";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";

interface Customer { id: string; name: string; phone: string; city: string | null; totalDue: number; }
interface DuePayment { id: string; paidAt: string; previousDue: number; amountPaid: number; balanceDue: number; notes: string | null; }

const lbl: React.CSSProperties = {
  display: "block", fontSize: "12px", fontWeight: 500,
  color: "#475569", marginBottom: "4px",
};
const inp: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px solid #e2e8f0", background: "white",
  padding: "0 12px", fontSize: "13px", color: "#0f172a", outline: "none",
};
const inpRo: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px dashed #e2e8f0", background: "#f8fafc",
  padding: "0 12px", fontSize: "13px", color: "#64748b", cursor: "default", outline: "none",
};

const TH: React.CSSProperties = {
  padding: "0 12px", height: "34px", textAlign: "left",
  color: "#1e4f7a", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.06em", textTransform: "uppercase",
  whiteSpace: "nowrap", borderBottom: "1px solid #bfdbfe",
};

function inputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#2d6a9f";
  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(45,106,159,0.12)";
}
function inputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#e2e8f0";
  e.currentTarget.style.boxShadow = "none";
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

  const dueCustomers = allCustomers.filter(c => c.totalDue > 0);
  const totalAllDue  = allCustomers.reduce((s, c) => s + (c.totalDue ?? 0), 0);
  const dueCount     = dueCustomers.length;

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { customerId: "", amountPaid: 0, notes: "" },
  });

  const customerId = useWatch({ control: form.control, name: "customerId" });
  const amountPaid = useWatch({ control: form.control, name: "amountPaid" });

  const selectedCustomer = allCustomers.find(c => c.id === customerId);
  const currentDue  = selectedCustomer?.totalDue ?? 0;
  const balanceDue  = Math.max(0, currentDue - (amountPaid || 0));
  const balPos      = balanceDue > 0;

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
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["due-payments", customerId] });
      toast.success("Payment recorded");
      form.reset({ customerId: "", amountPaid: 0, notes: "" });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="anim-fade" style={{
      padding: "20px", background: "#f8fafc", minHeight: "100%",
      display: "flex", flexDirection: "column", gap: "16px",
    }}>

      {/* ── Total Due Banner ── */}
      <div className="anim-slide-left" style={{
        background: "#2d6a9f", borderRadius: "10px",
        padding: "20px 28px", display: "flex",
        justifyContent: "space-between", alignItems: "center",
        boxShadow: "0 4px 16px rgba(45,106,159,0.18)",
      }}>
        <div>
          <p style={{
            color: "#94a3b8", fontSize: "12px", fontWeight: 600,
            letterSpacing: "0.1em", marginBottom: "6px", margin: 0,
          }}>
            TOTAL OUTSTANDING DUE
          </p>
          <p style={{
            color: "white", fontSize: "36px", fontWeight: 700,
            lineHeight: 1, margin: "6px 0 0 0",
          }}>
            {totalAllDue.toFixed(3)}
          </p>
          <p style={{ color: "#94a3b8", fontSize: "12px", marginTop: "6px", margin: 0 }}>
            across {dueCount} customer{dueCount !== 1 ? "s" : ""}
          </p>
        </div>
        <div style={{
          display: "flex", flexDirection: "column",
          alignItems: "center", gap: "8px",
        }}>
          <AlertCircle size={36} style={{ color: totalAllDue > 0 ? "#f59e0b" : "#475569" }} />
          <button
            onClick={() => qc.invalidateQueries({ queryKey: ["customers"] })}
            style={{
              background: "rgba(255,255,255,0.1)", color: "white",
              border: "1px solid rgba(255,255,255,0.2)",
              borderRadius: "6px", padding: "4px 12px",
              fontSize: "12px", cursor: "pointer",
              display: "flex", alignItems: "center", gap: "4px",
            }}
          >
            <RefreshCw size={12} /> Refresh
          </button>
        </div>
      </div>

      {/* Two-column: form + history */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "16px" }}>

        {/* ── Payment Form ── */}
        <div className="anim-slide-left card-hover" style={{
          background: "white", borderRadius: "10px",
          border: "1px solid #e2e8f0",
          overflow: "hidden",
        }}>
          <div style={{
            background: "#f0f7ff", borderBottom: "1px solid #e2e8f0",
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
                        options={dueCustomers.map(c => ({ value: c.id, label: `${c.name}${c.city ? ` — ${c.city}` : ""}` }))}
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
                  <input readOnly value={currentDue.toFixed(3)}
                    style={{
                      height: "36px", width: "100%", borderRadius: "6px",
                      border: currentDue > 0 ? "1px solid #fecaca" : "1px dashed #e2e8f0",
                      background: currentDue > 0 ? "#fef2f2" : "#f8fafc",
                      padding: "0 12px", fontSize: "15px", fontWeight: 700,
                      color: currentDue > 0 ? "#dc2626" : "#16a34a",
                      cursor: "default", outline: "none",
                    }} />
                </div>

                <FormField control={form.control} name="amountPaid" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>Update Due (Amount Paying) *</label>
                    <FormControl>
                      <input type="number" step="0.001" style={inp}
                        onFocus={inputFocus} onBlur={inputBlur}
                        value={field.value}
                        onChange={e => field.onChange(parseFloat(e.target.value) || 0)} />
                    </FormControl>
                  </FormItem>
                )} />

                <div>
                  <label style={lbl}>Balance Due</label>
                  <input readOnly value={balanceDue.toFixed(3)}
                    style={{
                      height: "36px", width: "100%", borderRadius: "6px",
                      border: `1px solid ${balPos ? "#fecaca" : "#bbf7d0"}`,
                      background: balPos ? "#fef2f2" : "#f0fdf4",
                      padding: "0 12px", fontSize: "15px", fontWeight: 700,
                      color: balPos ? "#dc2626" : "#16a34a",
                      cursor: "default", outline: "none",
                    }} />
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

                <div style={{ display: "flex", gap: "8px", paddingTop: "12px", borderTop: "1px solid #e2e8f0" }}>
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
                      background: "white", color: "#475569",
                      border: "1px solid #e2e8f0", height: "36px",
                      padding: "0 14px", borderRadius: "6px",
                      fontSize: "13px", cursor: "pointer",
                      display: "flex", alignItems: "center", gap: "6px",
                    }}
                    onMouseOver={(e) => (e.currentTarget.style.background = "#f0f7ff")}
                    onMouseOut={(e) => (e.currentTarget.style.background = "white")}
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
          background: "white", borderRadius: "10px",
          border: "1px solid #e2e8f0",
          overflow: "hidden", display: "flex", flexDirection: "column",
        }}>
          <div style={{
            background: "white", borderBottom: "1px solid #e2e8f0",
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
                  <tr style={{ background: "#e8f4fd" }}>
                    {["Date", "Prev. Due", "Paid", "Balance", "Notes"].map(h => (
                      <th key={h} style={TH}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paymentHistory.map((p, i) => (
                    <tr key={p.id} style={{
                      background: i % 2 === 0 ? "white" : "#fafbfc",
                      borderBottom: "1px solid #f1f5f9",
                    }}>
                      <td style={{ padding: "0 12px", height: "38px", whiteSpace: "nowrap", color: "#475569" }}>
                        {format(new Date(p.paidAt), "dd/MM/yy HH:mm")}
                      </td>
                      <td style={{ padding: "0 12px", color: "#dc2626", fontWeight: 600 }}>{p.previousDue.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "#16a34a", fontWeight: 600 }}>{p.amountPaid.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", fontWeight: 600, color: p.balanceDue > 0 ? "#dc2626" : "#16a34a" }}>
                        {p.balanceDue.toFixed(3)}
                      </td>
                      <td style={{ padding: "0 12px", color: "#64748b" }}>{p.notes ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
