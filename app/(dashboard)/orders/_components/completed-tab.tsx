"use client";

import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Save, RotateCcw } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";

interface Order {
  id: string; tokenNo: number; weight: number; finalWeight: number; contactNo: string;
  customer: { name: string; phone: string; city: string | null; };
  model: { name: string } | null;
}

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

function inputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#2d6a9f";
  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(45,106,159,0.12)";
}
function inputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#e2e8f0";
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

  const orderId        = useWatch({ control: form.control, name: "orderId" });
  const finishedWeight = useWatch({ control: form.control, name: "finishedWeight" });
  const wastage        = useWatch({ control: form.control, name: "wastage" });

  const selected    = processingOrders.find(o => o.id === orderId);
  const totalWeight = finishedWeight + wastage;
  const balance     = totalWeight - (selected?.weight ?? 0);
  const balPos      = balance > 0;

  const completeMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const res = await fetch(`/api/orders/${data.orderId}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ finishedWeight: data.finishedWeight, wastage: data.wastage, isRework: data.isRework }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed");
    },
    onSuccess: (_, vars) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success(vars.isRework ? "Sent back to Pending (Rework)" : "Order marked Completed");
      form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="anim-fade" style={{
      padding: "20px", background: "#f8fafc", minHeight: "100%",
      display: "flex", justifyContent: "center",
    }}>
      <div style={{ width: "100%", maxWidth: "600px" }}>
        <div className="anim-scale card-hover" style={{
          background: "white", borderRadius: "10px",
          border: "1px solid #e2e8f0",
          overflow: "hidden",
        }}>

          {/* Header */}
          <div style={{
            background: "#f0f7ff", borderBottom: "1px solid #e2e8f0",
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
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl>
                        <SelectTrigger className="h-9 text-[13px] border-[#e2e8f0] focus:ring-2 focus:ring-[#1e3a5f]/10 focus:border-[#1e3a5f]">
                          <SelectValue placeholder={isLoading ? "Loading..." : "Select token..."} />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {processingOrders.map(o => (
                          <SelectItem key={o.id} value={o.id}>
                            {o.tokenNo} — {o.customer.name} — {o.customer.city ?? ""}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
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
                        <input type="number" step="0.001" style={inp}
                          onFocus={inputFocus} onBlur={inputBlur}
                          value={field.value}
                          onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)} />
                      </FormControl>
                    </FormItem>
                  )} />
                  <FormField control={form.control} name="wastage" render={({ field }) => (
                    <FormItem>
                      <label style={lbl}>Wastage *</label>
                      <FormControl>
                        <input type="number" step="0.001" style={inp}
                          onFocus={inputFocus} onBlur={inputBlur}
                          value={field.value}
                          onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)} />
                      </FormControl>
                    </FormItem>
                  )} />

                  {/* Calculated */}
                  <div>
                    <label style={lbl}>Total Weight</label>
                    <input readOnly value={totalWeight.toFixed(3)}
                      style={{
                        height: "36px", width: "100%", borderRadius: "6px",
                        border: "1px solid #bfdbfe", background: "#e8f4fd",
                        padding: "0 12px", fontSize: "13px", fontWeight: 700,
                        color: "#1e4f7a", cursor: "default", outline: "none",
                      }} />
                  </div>
                  <div>
                    <label style={lbl}>Balance</label>
                    <input readOnly value={balance.toFixed(3)}
                      style={{
                        height: "36px", width: "100%", borderRadius: "6px",
                        border: `1px solid ${balPos ? "#fecaca" : "#bbf7d0"}`,
                        background: balPos ? "#fef2f2" : "#f0fdf4",
                        padding: "0 12px", fontSize: "13px", fontWeight: 700,
                        color: balPos ? "#dc2626" : "#16a34a",
                        cursor: "default", outline: "none",
                      }} />
                  </div>
                </div>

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
                  borderTop: "1px solid #e2e8f0",
                }}>
                  <button
                    disabled={!orderId || completeMutation.isPending}
                    onClick={form.handleSubmit(v => completeMutation.mutate(v))}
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
                    onClick={() => form.reset({ orderId: "", finishedWeight: 0, wastage: 0, isRework: false })}
                    className="btn-lift"
                    style={{
                      background: "white", color: "#475569",
                      border: "1px solid #e2e8f0", height: "36px", padding: "0 16px",
                      borderRadius: "6px", fontSize: "13px", fontWeight: 500,
                      cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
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
      </div>
    </div>
  );
}
