"use client";

export const dynamic = "force-dynamic";

import { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Search, Save, Loader2, Plus, X, PencilLine, Trash2 } from "lucide-react";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DecimalInput } from "@/components/ui/decimal-input";
import { formatMeasuredWeight } from "@/lib/weightCalc";

type Stage = "receiving" | "pending" | "processing" | "completed" | "delivery";
const STAGES: { key: Stage; status: string; label: string; title: string }[] = [
  { key: "receiving", status: "receiving", label: "Receiving", title: "EDIT RECEIVING ORDER" },
  { key: "pending", status: "pending", label: "Pending", title: "EDIT PENDING ORDER" },
  { key: "processing", status: "processing", label: "Processing", title: "EDIT PROCESSING ORDER" },
  { key: "completed", status: "completed", label: "Completed", title: "EDIT COMPLETED ORDER" },
  { key: "delivery", status: "delivered", label: "Delivery", title: "EDIT DELIVERY ORDER" },
];

interface EditOrder {
  id: string; tokenNo: number; billNo: string; recDate: string; contactNo: string;
  customerId: string; modelId: string | null; employeeId: string | null;
  weight: number; fineness: number; touchType: string | null; touchValue: number | null; customPurity: number | null;
  length: string | null; lengthUnit: string;
  finalWeight: number; finishedWeight: number | null; wastage: number; totalWeight: number | null; orderBalance: number;
  processingConfirmed: boolean; isRework: boolean; expectedDelivery: string | null; goldReturnedImmediately: boolean;
  remarks: string | null; weightRemarks: string | null;
  phoneOrder: boolean; status: string;
  customer: { id: string; name: string; phone: string | null; city: string | null; customerCode: string | null; totalDue: number };
  model: { name: string } | null;
  employee: { id: string; name: string } | null;
}
interface Employee { id: string; name: string; role: string; }
interface GoldModel { id: string; name: string; }

/* ── shared styles (reused from Receiving tab) ── */
const lbl: React.CSSProperties = { display: "block", fontSize: "12px", fontWeight: 500, color: "var(--ord-label)", marginBottom: "4px" };
const inp: React.CSSProperties = { height: "36px", width: "100%", borderRadius: "6px", border: "1px solid var(--ord-border)", background: "var(--ord-input-bg)", padding: "0 12px", fontSize: "13px", color: "var(--ord-text)", outline: "none" };
const inpRo: React.CSSProperties = { height: "36px", width: "100%", borderRadius: "6px", border: "1px dashed var(--ord-ro-border)", background: "var(--ord-ro-bg)", padding: "0 12px", fontSize: "13px", color: "var(--ord-ro-text)", cursor: "default", outline: "none" };
const TH: React.CSSProperties = { padding: "0 10px", height: "34px", textAlign: "left", color: "#475569", fontSize: "11px", fontWeight: 700, letterSpacing: "0.05em", textTransform: "uppercase", whiteSpace: "nowrap", background: "#f1f5f9", borderBottom: "1px solid var(--ord-thead-border)" };
const TD: React.CSSProperties = { padding: "0 10px", height: "40px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap", fontSize: "12px" };

function Ro({ label, value }: { label: string; value: React.ReactNode }) {
  return <div><label style={lbl}>{label}</label><input readOnly style={inpRo} value={value == null ? "" : String(value)} /></div>;
}

/* ════════════════════ one stage's edit panel ════════════════════ */
function EditOrderTab({ stage }: { stage: typeof STAGES[number] }) {
  const qc = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [f, setF] = useState<Record<string, unknown>>({});
  const [addOpen, setAddOpen] = useState(false);
  const [addAmount, setAddAmount] = useState(0);
  const [addNote, setAddNote] = useState("");
  const [addResult, setAddResult] = useState<string | null>(null);
  const [billNoError, setBillNoError] = useState<string | null>(null);

  const { data: orders = [], isLoading } = useQuery({
    queryKey: ["edit-orders", stage.status],
    queryFn: async () => {
      const res = await fetch(`/api/orders?status=${stage.status}`);
      return ((await res.json()).data ?? []) as EditOrder[];
    },
  });
  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => { const res = await fetch("/api/employees"); return ((await res.json()).data ?? []) as Employee[]; },
  });
  const { data: models = [] } = useQuery({
    queryKey: ["models"],
    queryFn: async () => { const res = await fetch("/api/models"); return ((await res.json()).data ?? []) as GoldModel[]; },
  });

  const selected = orders.find((o) => o.id === selectedId) ?? null;

  // Load the selected order's data into the form.
  useEffect(() => {
    if (!selected) { setF({}); setBillNoError(null); return; }
    setF({
      billNo: selected.billNo,
      contactNo: selected.contactNo ?? "",
      modelId: selected.modelId ?? "",
      employeeId: selected.employeeId ?? "",
      weight: selected.weight ?? 0,
      fineness: selected.fineness ?? 0,
      touchType: selected.touchType ?? "half",
      touchValue: selected.touchValue ?? 0,
      customPurity: selected.customPurity ?? 0,
      length: selected.length ?? "",
      lengthUnit: selected.lengthUnit ?? "INCH",
      finalWeight: selected.finalWeight ?? 0,
      finishedWeight: selected.finishedWeight ?? 0,
      wastage: selected.wastage ?? 0,
      totalWeight: selected.totalWeight ?? ((selected.finishedWeight ?? 0) + selected.wastage),
      balance: selected.orderBalance ?? 0,
      processingConfirmed: selected.processingConfirmed,
      isRework: selected.isRework,
      expectedDelivery: selected.expectedDelivery ? selected.expectedDelivery.split("T")[0] : "",
      goldReturnedImmediately: selected.goldReturnedImmediately,
      remarks: selected.remarks ?? "",
      weightRemarks: selected.weightRemarks ?? "",
    });
    setAddOpen(false); setAddAmount(0); setAddNote(""); setAddResult(null);
    setBillNoError(null);
  }, [selected]);

  const set = (k: string, v: unknown) => setF((p) => ({ ...p, [k]: v }));

  const checkBillNo = async (value: string) => {
    if (!selected) return;
    const trimmed = value.trim();
    if (!trimmed || trimmed === selected.billNo) { setBillNoError(null); return; }
    try {
      const res = await fetch(`/api/orders/check-bill?billNo=${encodeURIComponent(trimmed)}&excludeId=${selected.id}`);
      const json = await res.json();
      setBillNoError(json.exists ? "⚠ Bill number already exists" : null);
    } catch {
      setBillNoError(null);
    }
  };

  /* Total Weight & Balance are editable inputs (pre-filled with the computed values
     on load; admin can override). Recompute helper for the small "↺" reset link. */
  const totalWeight = Number(f.totalWeight ?? 0);
  const balance = Number(f.balance ?? 0);
  const recomputeTotals = () => {
    const t = Number(f.finishedWeight ?? 0) + Number(f.wastage ?? 0);
    setF((p) => ({ ...p, totalWeight: t, balance: t - Number(f.weight ?? 0) }));
  };

  const showEmployee = stage.key !== "receiving";
  const showConfirm = stage.key === "processing" || stage.key === "completed" || stage.key === "delivery";
  const showCompletion = stage.key === "completed" || stage.key === "delivery";
  const isCompleted = stage.key === "completed" || stage.key === "delivery";
  const isLockedDue = selected ? ["completed", "delivered"].includes(selected.status) : false;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      const trimmedBill = String(f.billNo ?? "").trim();
      if (trimmedBill !== selected.billNo) {
        const checkRes = await fetch(`/api/orders/check-bill?billNo=${encodeURIComponent(trimmedBill)}&excludeId=${selected.id}`);
        const checkJson = await checkRes.json();
        if (checkJson.exists) {
          setBillNoError("⚠ Bill number already exists");
          throw new Error("Bill number already exists");
        }
      }
      // Everything is editable except the 4 customer-identity fields. Send the fields
      // visible at this stage; Total Weight & Balance save as-is (no due cascade).
      const payload: Record<string, unknown> = {
        billNo: trimmedBill,
        modelId: f.modelId || null,
        weight: Number(f.weight),
        fineness: Number(f.fineness),
        touchType: f.touchType,
        touchValue: Number(f.touchValue),
        customPurity: Number(f.customPurity),
        length: (f.length as string) ?? "",
        lengthUnit: (f.lengthUnit as string) || "INCH",
        weightRemarks: (f.weightRemarks as string) || null,
      };
      if (stage.key === "receiving" || stage.key === "pending" || stage.key === "processing") {
        payload.remarks = (f.remarks as string) || null;
      }
      if (showEmployee) payload.employeeId = f.employeeId || null;
      if (showConfirm) payload.processingConfirmed = !!f.processingConfirmed;
      if (showCompletion) {
        Object.assign(payload, {
          finalWeight: Number(f.finalWeight),
          finishedWeight: Number(f.finishedWeight),
          wastage: Number(f.wastage),
          totalWeight: Number(f.totalWeight),
          orderBalance: Number(f.balance),
          isRework: !!f.isRework,
        });
      }
      if (stage.key === "delivery") {
        Object.assign(payload, { expectedDelivery: f.expectedDelivery || null, goldReturnedImmediately: !!f.goldReturnedImmediately });
      }
      const res = await fetch(`/api/orders/${selected.id}/edit`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to save");
      return (await res.json()) as { data?: Partial<EditOrder>; whatsapp?: "sent" | "failed" | "skipped" | "none" };
    },
    onSuccess: (r) => {
      // Merge the server-confirmed row (billNo included) into the cached list right away —
      // don't wait on the invalidate-triggered refetch, so the header badge and the
      // right-hand table both reflect the saved bill number immediately, not the stale one.
      if (r?.data && selected) {
        const confirmed = r.data;
        qc.setQueryData<EditOrder[]>(["edit-orders", stage.status], (old) =>
          old?.map((o) => (o.id === selected.id ? { ...o, ...confirmed } : o))
        );
        if (confirmed.billNo != null) {
          set("billNo", confirmed.billNo);
          setBillNoError(null);
        }
      }
      qc.invalidateQueries({ queryKey: ["edit-orders", stage.status] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      if (r?.whatsapp === "sent") toast.success("✓ Changes saved — corrected details sent to customer");
      else if (r?.whatsapp === "failed") toast.success("✓ Changes saved (WhatsApp send failed)");
      else toast.success("Changes saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addWeightMutation = useMutation({
    mutationFn: async () => {
      if (!selected) return null;
      const res = await fetch(`/api/orders/${selected.id}/add-weight`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: addAmount, note: addNote || undefined }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to add weight");
      return (await res.json()) as { previousWeight: number; newWeight: number; dueChanged: boolean; oldDue: number | null; newDue: number | null; whatsapp?: "sent" | "failed" | "skipped" | "none"; customerName?: string };
    },
    onSuccess: (r) => {
      if (!r) return;
      let msg = `✓ Added ${addAmount.toFixed(3)}g — new total weight: ${r.newWeight.toFixed(3)}g`;
      if (r.dueChanged && r.oldDue != null && r.newDue != null) {
        msg += `  ·  Customer balance updated: ${r.oldDue.toFixed(3)}g → ${r.newDue.toFixed(3)}g`;
      }
      setAddResult(msg);
      setAddOpen(false); setAddAmount(0); setAddNote("");
      set("weight", r.newWeight);
      qc.invalidateQueries({ queryKey: ["edit-orders", stage.status] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["reports-due-grouped"] });
      const who = r.customerName ?? "customer";
      if (r.whatsapp === "sent") toast.success(`Weight added — WhatsApp confirmation sent to ${who}`);
      else if (r.whatsapp === "failed") toast.success("Weight added — WhatsApp message could not be sent");
      else toast.success("Weight added");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      const res = await fetch(`/api/orders/${selected.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to delete");
    },
    onSuccess: () => {
      setDeleteOpen(false);
      setSelectedId(null);
      qc.invalidateQueries({ queryKey: ["edit-orders", stage.status] });
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["customers"] });
      qc.invalidateQueries({ queryKey: ["reports-due-grouped"] });
      toast.success("Order deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const filtered = orders.filter((o) => o.customer.name.toLowerCase().includes(search.trim().toLowerCase()));

  /* ── right-table columns per stage ── */
  const headerCols: string[] = stage.key === "receiving"
    ? ["Bill No", "Token", "Date", "Time", "Customer", "Area", "Model", "Weight", "Fineness"]
    : stage.key === "pending"
    ? ["Bill No", "Token", "Date", "Time", "Customer", "Mobile", "Area", "Model", "Weight", "Final WG", "Employee"]
    : stage.key === "processing"
    ? ["Bill No", "Token", "Date", "Time", "Customer", "Mobile", "Area", "Model", "Weight", "Final Wt", "Employee", "Confirm"]
    : stage.key === "completed"
    ? ["Bill No", "Token", "Date", "Customer", "Model", "Finished Wt", "Wastage", "Balance"]
    : ["Bill No", "Token", "Date", "Customer", "Model", "Expected", "Gold Returned"];

  const billCell = (o: EditOrder): React.ReactNode => (
    <span>
      {o.billNo}
      {o.phoneOrder && (
        <span style={{ marginLeft: "5px", background: "#f1f5f9", color: "#475569", fontSize: "9px", fontWeight: 700, padding: "1px 5px", borderRadius: "10px" }}>Phone</span>
      )}
    </span>
  );
  const rowCells = (o: EditOrder): React.ReactNode[] => {
    const date = format(new Date(o.recDate), "dd/MM/yy");
    const time = format(new Date(o.recDate), "HH:mm");
    const bal = o.orderBalance ?? 0;
    const bill = billCell(o);
    if (stage.key === "receiving")
      return [bill, o.tokenNo, date, time, o.customer.name, o.customer.city ?? "—", o.model?.name ?? "—", o.phoneOrder ? "—" : formatMeasuredWeight(o.weight), o.fineness.toFixed(3)];
    if (stage.key === "pending")
      return [bill, o.tokenNo, date, time, o.customer.name, o.customer.phone ?? "—", o.customer.city ?? "—", o.model?.name ?? "—", formatMeasuredWeight(o.weight), o.finalWeight.toFixed(3), o.employee?.name ?? "—"];
    if (stage.key === "processing")
      return [bill, o.tokenNo, date, time, o.customer.name, o.customer.phone ?? "—", o.customer.city ?? "—", o.model?.name ?? "—", formatMeasuredWeight(o.weight), o.finalWeight.toFixed(3), o.employee?.name ?? "—", o.processingConfirmed ? "✓" : "—"];
    if (stage.key === "completed")
      return [bill, o.tokenNo, date, o.customer.name, o.model?.name ?? "—", o.finishedWeight?.toFixed(3) ?? "—", o.wastage.toFixed(3), `${bal.toFixed(3)}`];
    return [bill, o.tokenNo, date, o.customer.name, o.model?.name ?? "—", o.expectedDelivery ? format(new Date(o.expectedDelivery), "dd/MM/yy") : "—", o.goldReturnedImmediately ? "✓ Returned" : bal < 0 ? "Pending" : "—"];
  };

  const balColor = balance > 0.0005 ? "#dc2626" : balance < -0.0005 ? "#2563aa" : "#16a34a";
  const balLabel = balance > 0.0005 ? `Customer owes ${balance.toFixed(3)}g` : balance < -0.0005 ? `Shop owes ${Math.abs(balance).toFixed(3)}g` : "Perfect balance";

  return (
    <div style={{ display: "grid", gridTemplateColumns: "45% 55%", gap: "20px", height: "calc(100vh - 230px)" }}>
      {/* ═══ LEFT: FORM ═══ */}
      <div className="card-hover" style={{ background: "var(--ord-card)", borderRadius: "10px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ background: "var(--ord-formhead-bg)", borderBottom: "1px solid #e2e8f0", padding: "14px 20px", display: "flex", justifyContent: "space-between", alignItems: "center", flexShrink: 0 }}>
          <span style={{ color: "#2d6a9f", fontSize: "13px", fontWeight: 700, letterSpacing: "0.08em" }}>{stage.title}</span>
          {selected && (
            <div style={{ display: "flex", gap: "8px" }}>
              <span style={{ background: "#c8960c", color: "white", padding: "4px 12px", borderRadius: "6px", fontSize: "12px", fontWeight: 700 }}>TOKEN: {String(selected.tokenNo).padStart(3, "0")}</span>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
                  <span style={{ color: "#94a3b8", fontSize: "11px", fontWeight: 700 }}>BILL:</span>
                  <input
                    value={String(f.billNo ?? "")}
                    onChange={(e) => set("billNo", e.target.value)}
                    onBlur={(e) => checkBillNo(e.target.value)}
                    style={{
                      background: "#1e3a5f", color: "white", border: `1px solid ${billNoError ? "#dc2626" : "#2d6a9f"}`,
                      borderRadius: "6px", padding: "4px 12px", fontWeight: 600, fontSize: "14px",
                      width: "90px", minWidth: "80px", textAlign: "center", outline: "none",
                    }}
                  />
                </div>
                {billNoError && <p style={{ color: "#dc2626", fontSize: "11px", margin: "4px 0 0 0" }}>{billNoError}</p>}
              </div>
              {selected.phoneOrder && (
                <span style={{ background: "#f1f5f9", color: "#475569", padding: "4px 12px", borderRadius: "6px", fontSize: "12px", fontWeight: 700 }}>Phone Order</span>
              )}
            </div>
          )}
        </div>

        <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
          {!selected ? (
            <div style={{ height: "100%", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: "14px", textAlign: "center" }}>
              Select an order from the list to edit.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "14px" }}>
              {/* Customer (read-only carry-forward) */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <Ro label="Rec. Date" value={format(new Date(selected.recDate), "dd MMM yyyy HH:mm")} />
                <Ro label="Contact No" value={selected.contactNo} />
                <Ro label="Customer ID" value={selected.customer.customerCode ?? "—"} />
                <Ro label="Name" value={selected.customer.name} />
                <Ro label="Area" value={selected.customer.city ?? "—"} />
                {/* Model — editable on every stage */}
                <div><label style={lbl}>Model</label>
                  <select style={{ ...inp, cursor: "pointer" }} value={String(f.modelId ?? "")} onChange={(e) => set("modelId", e.target.value)}>
                    <option value="">— none —</option>
                    {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                  </select></div>
              </div>

              {/* Measurements — editable on every stage */}
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                <div><label style={lbl}>Fineness</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.fineness ?? 0)} onChange={(n) => set("fineness", n)} /></div>
                <div><label style={lbl}>Touch Value</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.touchValue ?? 0)} onChange={(n) => set("touchValue", n)} /></div>
                <div><label style={lbl}>Touch Type</label>
                  <select style={{ ...inp, cursor: "pointer" }} value={String(f.touchType ?? "half")} onChange={(e) => set("touchType", e.target.value)}>
                    <option value="half">Half Touch</option><option value="full">Full Touch</option><option value="purity">Purity</option>
                  </select></div>
                {f.touchType === "purity" && <div><label style={lbl}>Custom Purity %</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.customPurity ?? 0)} onChange={(n) => set("customPurity", n)} /></div>}
                <div><label style={lbl}>Length</label><input type="text" style={inp} placeholder="e.g. 12.5+12.5" value={String(f.length ?? "")} onChange={(e) => set("length", e.target.value)} /></div>
                <div><label style={lbl}>Unit</label>
                  <select style={{ ...inp, cursor: "pointer" }} value={String(f.lengthUnit ?? "INCH")} onChange={(e) => set("lengthUnit", e.target.value)}>
                    <option value="INCH">INCH</option><option value="PIDI">PIDI</option><option value="SIZE">SIZE</option><option value="Plastic Size">Plastic Size</option><option value="Steel Size">Steel Size</option>
                  </select></div>
              </div>

              {/* Weight (Original) — editable + Add Weight link (every stage) */}
              <div>
                <label style={lbl}>Weight (g){stage.key === "receiving" ? "" : " (Original)"}</label>
                <DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.weight ?? 0)} onChange={(n) => set("weight", n)} />
                <button type="button" onClick={() => { setAddOpen((o) => !o); setAddResult(null); }}
                  style={{ marginTop: "4px", background: "none", border: "none", color: "#2d6a9f", fontSize: "12px", cursor: "pointer", padding: 0, textDecoration: addOpen ? "underline" : "none" }}
                  onMouseOver={(e) => (e.currentTarget.style.textDecoration = "underline")}
                  onMouseOut={(e) => (e.currentTarget.style.textDecoration = addOpen ? "underline" : "none")}>
                  + Add Weight
                </button>
                {addResult && <p style={{ color: "#16a34a", fontSize: "11px", margin: "4px 0 0 0" }}>{addResult}</p>}
                {addOpen && (
                  <div style={{ marginTop: "8px", padding: "12px", background: "#f0f7ff", border: "1px solid #bfdbfe", borderRadius: "6px", display: "flex", flexDirection: "column", gap: "8px" }}>
                    <div><label style={lbl}>Amount (g) *</label><DecimalInput style={inp} value={addAmount} onChange={setAddAmount} placeholder="0.000" decimals={3} /></div>
                    <div><label style={lbl}>Note (optional)</label><input style={inp} value={addNote} onChange={(e) => setAddNote(e.target.value)} placeholder="Reason..." /></div>
                    {isLockedDue && <p style={{ color: "#b45309", fontSize: "11px", margin: 0 }}>Order already completed — this will reduce the customer&apos;s due by the added amount and log a payment.</p>}
                    <div style={{ display: "flex", gap: "8px" }}>
                      <button type="button" onClick={() => addWeightMutation.mutate()} disabled={addAmount <= 0 || addWeightMutation.isPending}
                        style={{ background: "#2d6a9f", color: "white", border: "none", height: "32px", padding: "0 14px", borderRadius: "6px", fontSize: "12px", fontWeight: 600, cursor: addAmount <= 0 ? "not-allowed" : "pointer", opacity: addAmount <= 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
                        {addWeightMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <Plus size={13} />} Add
                      </button>
                      <button type="button" onClick={() => { setAddOpen(false); setAddAmount(0); setAddNote(""); }}
                        style={{ background: "white", color: "#64748b", border: "1px solid #e2e8f0", height: "32px", padding: "0 14px", borderRadius: "6px", fontSize: "12px", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "4px" }}>
                        <X size={13} /> Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* Weight Remarks — editable on every tab, persists to the bill */}
              <div>
                <label style={lbl}>Weight Remarks</label>
                <input style={inp} value={String(f.weightRemarks ?? "")} onChange={(e) => set("weightRemarks", e.target.value)} placeholder="Notes about the gold/weight..." />
              </div>

              {/* Employee — editable from Pending onward */}
              {showEmployee && (
                <div><label style={lbl}>Employee</label>
                  <select style={{ ...inp, cursor: "pointer" }} value={String(f.employeeId ?? "")} onChange={(e) => set("employeeId", e.target.value)}>
                    <option value="">— unassigned —</option>
                    {employees.map((em) => <option key={em.id} value={em.id}>{em.name} ({em.role})</option>)}
                  </select></div>
              )}

              {/* Confirm status — editable from Processing onward */}
              {showConfirm && (
                <label style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 12px", background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: "6px", cursor: "pointer" }}>
                  <input type="checkbox" checked={!!f.processingConfirmed} onChange={(e) => set("processingConfirmed", e.target.checked)} />
                  <span style={{ fontSize: "13px", color: "#c2410c", fontWeight: 500 }}>Processing confirmed (ready for Completed)</span>
                </label>
              )}

              {/* General Remarks — editable on Receiving / Pending / Processing only */}
              {(stage.key === "receiving" || stage.key === "pending" || stage.key === "processing") && (
                <div>
                  <label style={lbl}>Remarks</label>
                  <textarea value={String(f.remarks ?? "")} onChange={(e) => set("remarks", e.target.value)} rows={2}
                    placeholder="Notes..."
                    style={{ width: "100%", minHeight: "56px", borderRadius: "6px", border: "1px solid var(--ord-border)", background: "var(--ord-input-bg)", padding: "8px 12px", fontSize: "13px", color: "var(--ord-text)", outline: "none", resize: "vertical", fontFamily: "inherit" }} />
                </div>
              )}

              {/* Completion — editable from Completed onward (incl. Delivery) */}
              {showCompletion && (
                <>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
                    <div><label style={lbl}>Final Weight (Recv)</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.finalWeight ?? selected.finalWeight)} onChange={(n) => set("finalWeight", n)} /></div>
                    <div><label style={lbl}>Finished Weight *</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.finishedWeight ?? 0)} onChange={(n) => set("finishedWeight", n)} /></div>
                    <div><label style={lbl}>Wastage *</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={Number(f.wastage ?? 0)} onChange={(n) => set("wastage", n)} /></div>
                    <div><label style={lbl}>Total Weight</label><DecimalInput style={inp} placeholder="0.000" decimals={3} value={totalWeight} onChange={(n) => set("totalWeight", n)} /></div>
                  </div>
                  <div>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <label style={lbl}>Balance</label>
                      <button type="button" onClick={recomputeTotals}
                        style={{ background: "none", border: "none", color: "#2d6a9f", fontSize: "11px", cursor: "pointer", padding: 0 }}>↺ recompute</button>
                    </div>
                    <DecimalInput placeholder="0.000" decimals={3} style={{ ...inp, border: `1px solid ${balance > 0 ? "#fecaca" : balance < 0 ? "#bfdbfe" : "#bbf7d0"}`, background: balance > 0 ? "#fef2f2" : balance < 0 ? "#eff6ff" : "#f0fdf4", fontWeight: 700, color: balColor }} value={balance} onChange={(n) => set("balance", n)} />
                    <p style={{ fontSize: "11px", margin: "4px 0 0 0", color: balColor }}>{balLabel}</p>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 12px", background: "#fff7ed", border: "1px solid #fed7aa", borderRadius: "6px", cursor: "pointer" }}>
                    <input type="checkbox" checked={!!f.isRework} onChange={(e) => set("isRework", e.target.checked)} />
                    <span style={{ fontSize: "13px", color: "#c2410c", fontWeight: 500 }}>Rework — send back to Pending</span>
                  </label>
                </>
              )}

              {/* Delivery: expected date + gold returned + status */}
              {stage.key === "delivery" && (
                <>
                  <div><label style={lbl}>Expected Delivery</label>
                    <input type="date" style={inp} value={String(f.expectedDelivery ?? "")} onChange={(e) => set("expectedDelivery", e.target.value)} /></div>
                  {balance < 0 && (
                    <label style={{ display: "flex", alignItems: "center", gap: "10px", padding: "10px 12px", background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "6px", cursor: "pointer" }}>
                      <input type="checkbox" checked={!!f.goldReturnedImmediately} onChange={(e) => set("goldReturnedImmediately", e.target.checked)} />
                      <span style={{ fontSize: "13px", color: "#1e40af" }}>Gold returned to customer at delivery</span>
                    </label>
                  )}
                  <Ro label="Delivery Status" value="Delivered" />
                </>
              )}
            </div>
          )}
        </div>

        {/* Footer: Save + warning */}
        {selected && (
          <div style={{ borderTop: "1px solid #e2e8f0", padding: "12px 20px", flexShrink: 0 }}>
            <div style={{ display: "flex", gap: "8px" }}>
              <button type="button" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || !!billNoError}
                style={{ background: "#2d6a9f", color: "white", border: "none", height: "38px", padding: "0 20px", borderRadius: "6px", fontSize: "13px", fontWeight: 600, cursor: billNoError ? "not-allowed" : "pointer", opacity: billNoError ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
                {saveMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />} SAVE CHANGES
              </button>
              <button type="button" onClick={() => setDeleteOpen(true)}
                style={{ background: "white", color: "#dc2626", border: "1px solid #dc2626", height: "38px", padding: "0 16px", borderRadius: "6px", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
                <Trash2 size={14} /> Delete Order
              </button>
            </div>
            {isCompleted && (
              <p style={{ color: "#b45309", fontSize: "11px", margin: "8px 0 0 0" }}>
                ⚠ Changes here are saved to this order, but will NOT automatically update the customer&apos;s live due balance. Use &apos;+ Add Weight&apos; or the Due tab if the customer&apos;s balance also needs to change.
              </p>
            )}
          </div>
        )}
      </div>

      {/* ═══ RIGHT: TABLE ═══ */}
      <div className="card-hover" style={{ background: "var(--ord-card)", borderRadius: "10px", border: "1px solid #e2e8f0", overflow: "hidden", display: "flex", flexDirection: "column" }}>
        <div style={{ borderBottom: "1px solid #e2e8f0", padding: "12px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", flexShrink: 0 }}>
          <span style={{ color: "#1e3a5f", fontSize: "12px", fontWeight: 700, letterSpacing: "0.1em" }}>
            {stage.label.toUpperCase()} ORDERS
            <span style={{ marginLeft: "8px", background: "#e8f4fd", color: "#2d6a9f", fontSize: "11px", fontWeight: 700, padding: "1px 8px", borderRadius: "10px" }}>{filtered.length}</span>
          </span>
          <div style={{ position: "relative", width: "200px" }}>
            <Search size={14} style={{ position: "absolute", left: "10px", top: "50%", transform: "translateY(-50%)", color: "#94a3b8" }} />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search customer..."
              style={{ width: "100%", height: "32px", border: "1px solid var(--ord-border)", borderRadius: "6px", fontSize: "12px", padding: "0 10px 0 30px", background: "var(--ord-input-bg)", color: "var(--ord-text)", outline: "none" }} />
          </div>
        </div>
        <div style={{ flex: 1, overflow: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>{headerCols.map((h) => <th key={h} style={TH}>{h}</th>)}</tr></thead>
            <tbody>
              {isLoading ? (
                <tr><td colSpan={headerCols.length} style={{ padding: "24px", textAlign: "center", color: "#94a3b8" }}>Loading…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={headerCols.length} style={{ padding: "24px", textAlign: "center", color: "#94a3b8" }}>No {stage.label.toLowerCase()} orders</td></tr>
              ) : (
                filtered.map((o, i) => {
                  const isSel = o.id === selectedId;
                  return (
                    <tr key={o.id} onClick={() => setSelectedId(o.id)}
                      style={{ cursor: "pointer", background: isSel ? "#e8f4fd" : i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)", borderBottom: "1px solid var(--ord-divider)", borderLeft: isSel ? "3px solid #1e3a5f" : "3px solid transparent" }}
                      onMouseOver={(e) => { if (!isSel) e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                      onMouseOut={(e) => { if (!isSel) e.currentTarget.style.background = i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)"; }}>
                      {rowCells(o).map((c, j) => (
                        <td key={j} style={{ ...TD, ...(j === 0 ? { color: "#2d6a9f", fontWeight: 700, fontFamily: "ui-monospace, monospace" } : j === 1 ? { color: "#c8960c", fontWeight: 700 } : {}) }}>{c}</td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Delete confirmation */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-[420px]">
          <DialogHeader><DialogTitle>Delete this order?</DialogTitle></DialogHeader>
          <p style={{ fontSize: "13px", color: "#475569", margin: 0 }}>
            {selected && (
              <>This will permanently delete Bill <strong>{selected.billNo}</strong>, Token <strong>{selected.tokenNo}</strong> ({selected.model?.name ?? "—"}). This cannot be undone.</>
            )}
          </p>
          <DialogFooter>
            <button type="button" onClick={() => setDeleteOpen(false)}
              style={{ background: "white", color: "#475569", border: "1px solid #e2e8f0", height: "36px", padding: "0 16px", borderRadius: "6px", fontSize: "13px", fontWeight: 500, cursor: "pointer" }}>
              Cancel
            </button>
            <button type="button" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}
              style={{ background: "#dc2626", color: "white", border: "none", height: "36px", padding: "0 18px", borderRadius: "6px", fontSize: "13px", fontWeight: 600, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: "6px" }}>
              {deleteMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />} Delete
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function EditOrdersPage() {
  return (
    <div className="space-y-4">
      <div>
        <div style={{ background: "#2d6a9f", color: "white", borderRadius: "10px", padding: "16px 20px" }}>
          <h2 style={{ fontSize: "18px", fontWeight: 700, margin: 0, display: "flex", alignItems: "center", gap: "8px" }}>
            <PencilLine size={20} /> Edit Orders
          </h2>
          <p style={{ fontSize: "12px", opacity: 0.85, margin: "4px 0 0 0", letterSpacing: "0.04em" }}>
            Receiving → Pending → Processing → Completed → Delivery
          </p>
        </div>
      </div>

      <Tabs defaultValue="receiving">
        <TabsList className="flex flex-wrap h-auto gap-1">
          {STAGES.map((s) => <TabsTrigger key={s.key} value={s.key}>{s.label}</TabsTrigger>)}
        </TabsList>
        {STAGES.map((s) => (
          <TabsContent key={s.key} value={s.key}><EditOrderTab stage={s} /></TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
