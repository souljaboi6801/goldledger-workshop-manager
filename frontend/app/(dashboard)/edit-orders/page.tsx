"use client";

export const dynamic = "force-dynamic";

import { useEffect, useRef, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Save, Loader2, Plus, X, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { DecimalInput } from "@/components/ui/decimal-input";
import {
  Cell, DueKey, Fact, Field, ListState, PanelHeading, PickOne, RowButton, RowsTable, SearchBox, StageTabs, dueTone, fieldClass, readOnlyClass, showPanel,
} from "@/components/screen-parts";
import { cn } from "@/lib/utils";
import { calcWeight, formatMeasuredWeight, type TouchType } from "@/lib/weightCalc";
import { apiFetch, readError } from "@/lib/api";
import { savedText, type WhatsAppResult } from "@/lib/whatsapp-result";

type Stage = "receiving" | "pending" | "processing" | "completed" | "delivery";
const STAGES: { key: Stage; status: string; label: string; title: string }[] = [
  { key: "receiving", status: "receiving", label: "Receiving", title: "Edit receiving order" },
  { key: "pending", status: "pending", label: "Pending", title: "Edit pending order" },
  { key: "processing", status: "processing", label: "Processing", title: "Edit processing order" },
  { key: "completed", status: "completed", label: "Completed", title: "Edit completed order" },
  { key: "delivery", status: "delivered", label: "Delivery", title: "Edit delivery order" },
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

/** The fields the weight is calculated from. */
const MEASURES = ["fineness", "touchValue", "touchType", "customPurity"];

const numberClass = cn(fieldClass, "tabular-nums");
const selectClass = cn(fieldClass, "cursor-pointer");

/** One named part of the form, two fields to a row. */
function FormPart({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="mt-7 min-w-0">
      <legend className="mb-3 text-[17px] font-semibold">{title}</legend>
      <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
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
      const res = await apiFetch(`/orders?status=${stage.status}`);
      return ((await res.json()).data ?? []) as EditOrder[];
    },
  });
  const { data: employees = [] } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => { const res = await apiFetch("/employees"); return ((await res.json()).data ?? []) as Employee[]; },
  });
  const { data: models = [] } = useQuery({
    queryKey: ["models"],
    queryFn: async () => { const res = await apiFetch("/models"); return ((await res.json()).data ?? []) as GoldModel[]; },
  });

  const selected = orders.find((o) => o.id === selectedId) ?? null;

  // Load the selected order's data into the form.
  useEffect(() => {
    // The form is an editable copy of the picked order, so it is filled after the pick.
    // eslint-disable-next-line react-hooks/set-state-in-effect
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

  const set = (k: string, v: unknown) => setF((p) => {
    const next = { ...p, [k]: v };
    // New measurements always give a new weight. A weight typed after this is kept.
    if (MEASURES.includes(k) && p[k] !== v) {
      next.weight = calcWeight(Number(next.touchValue), Number(next.fineness), String(next.touchType) as TouchType, Number(next.customPurity));
    }
    return next;
  });

  const checkBillNo = async (value: string) => {
    if (!selected) return;
    const trimmed = value.trim();
    if (!trimmed || trimmed === selected.billNo) { setBillNoError(null); return; }
    try {
      const res = await apiFetch(`/orders/check-bill?billNo=${encodeURIComponent(trimmed)}&excludeId=${selected.id}`);
      const json = await res.json();
      setBillNoError(json.exists ? "⚠ Bill number already exists" : null);
    } catch {
      setBillNoError(null);
    }
  };

  /* Total Weight & Balance are editable inputs (pre-filled with the computed values
     on load; admin can override). Recompute helper for the small "↺" reset link. */
  const balance = Number(f.balance ?? 0);
  const recomputeTotals = () => {
    const t = Number(f.finishedWeight ?? 0) + Number(f.wastage ?? 0);
    setF((p) => ({ ...p, totalWeight: t, balance: t - Number(f.weight ?? 0) }));
  };

  const showEmployee = stage.key !== "receiving";
  const showConfirm = stage.key === "processing" || stage.key === "completed" || stage.key === "delivery";
  const showCompletion = stage.key === "completed" || stage.key === "delivery";
  const showRemarks = !showCompletion;
  const isCompleted = stage.key === "completed" || stage.key === "delivery";
  const isLockedDue = selected ? ["completed", "delivered"].includes(selected.status) : false;

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      const trimmedBill = String(f.billNo ?? "").trim();
      if (trimmedBill !== selected.billNo) {
        const checkRes = await apiFetch(`/orders/check-bill?billNo=${encodeURIComponent(trimmedBill)}&excludeId=${selected.id}`);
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
      const res = await apiFetch(`/orders/${selected.id}/edit`, {
        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as { data?: Partial<EditOrder>; whatsapp?: WhatsAppResult };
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
      toast.success(savedText("Changes saved", r?.whatsapp, "✓ Changes saved — corrected details sent to customer"));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const addWeightMutation = useMutation({
    mutationFn: async () => {
      if (!selected) return null;
      const res = await apiFetch(`/orders/${selected.id}/add-weight`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: addAmount, note: addNote || undefined }),
      });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as { previousWeight: number; newWeight: number; dueChanged: boolean; oldDue: number | null; newDue: number | null; whatsapp?: WhatsAppResult; customerName?: string };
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
      toast.success(savedText("Weight added", r.whatsapp, `Weight added — WhatsApp confirmation sent to ${who}`));
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const [deleteOpen, setDeleteOpen] = useState(false);
  const deleteMutation = useMutation({
    mutationFn: async () => {
      if (!selected) return;
      const res = await apiFetch(`/orders/${selected.id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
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

  const balanceTone = balance > 0.0005 ? "text-gold" : balance < -0.0005 ? "text-sapphire" : "text-foreground";
  const balLabel = balance > 0.0005 ? `Customer owes ${balance.toFixed(3)} g` : balance < -0.0005 ? `Shop owes ${Math.abs(balance).toFixed(3)} g` : "Perfect balance";

  const formRef = useRef<HTMLElement>(null);
  const pick = (id: string) => {
    setSelectedId(id);
    showPanel(formRef);
  };

  const number = (key: string, label: string) => (
    <Field label={label}>
      <DecimalInput className={numberClass} placeholder="0.000" decimals={3} value={Number(f[key] ?? 0)} onChange={(n) => set(key, n)} />
    </Field>
  );
  const tick = (key: string, label: string) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-input px-3 text-[15px] font-medium">
      <Checkbox checked={!!f[key]} onCheckedChange={(c) => set(key, !!c)} />
      {label}
    </label>
  );

  return (
    <div className="grid items-start gap-x-10 gap-y-10 xl:grid-cols-2">
      {/* ═══ FORM ═══ */}
      <section ref={formRef} aria-label={stage.title} className="order-2 min-w-0 xl:order-1">
        <PanelHeading title={stage.title} />
        {!selected ? (
          <PickOne>Select an order from the list to edit</PickOne>
        ) : (
          <>
            {/* Who and when: shown, never edited here */}
            <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-md bg-muted px-4 py-4 sm:grid-cols-3">
              <Fact label="Name">{selected.customer.name}</Fact>
              <Fact label="Contact No">{selected.contactNo}</Fact>
              <Fact label="Area">{selected.customer.city}</Fact>
              <Fact label="Customer ID">{selected.customer.customerCode}</Fact>
              <Fact label="Token">{String(selected.tokenNo).padStart(3, "0")}{selected.phoneOrder && " (Phone order)"}</Fact>
              <Fact label="Rec. Date">{format(new Date(selected.recDate), "dd MMM yyyy HH:mm")}</Fact>
            </dl>

            {isCompleted && (
              <p className="mt-4 text-[15px]">
                Changes here are saved to this order, but will <strong>not</strong> automatically update the customer&apos;s live
                due balance. Use &apos;Add Weight&apos; or the Due tab if the customer&apos;s balance also needs to change.
              </p>
            )}

            <FormPart title="Bill and item">
              <Field label="Bill No" error={billNoError}>
                <input
                  className={cn(fieldClass, "font-semibold", billNoError && "border-destructive")}
                  aria-invalid={!!billNoError}
                  value={String(f.billNo ?? "")}
                  onChange={(e) => set("billNo", e.target.value)}
                  onBlur={(e) => checkBillNo(e.target.value)}
                />
              </Field>
              <Field label="Model">
                <select className={selectClass} value={String(f.modelId ?? "")} onChange={(e) => set("modelId", e.target.value)}>
                  <option value="">— none —</option>
                  {models.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
                </select>
              </Field>
              <Field label="Length">
                <input className={fieldClass} placeholder="e.g. 12.5+12.5" value={String(f.length ?? "")} onChange={(e) => set("length", e.target.value)} />
              </Field>
              <Field label="Unit">
                <select className={selectClass} value={String(f.lengthUnit ?? "INCH")} onChange={(e) => set("lengthUnit", e.target.value)}>
                  <option value="INCH">INCH</option><option value="PIDI">PIDI</option><option value="SIZE">SIZE</option><option value="Plastic Size">Plastic Size</option><option value="Steel Size">Steel Size</option>
                </select>
              </Field>
              {/* Employee: from Pending onward */}
              {showEmployee && (
                <Field label="Employee" className="sm:col-span-2">
                  <select className={selectClass} value={String(f.employeeId ?? "")} onChange={(e) => set("employeeId", e.target.value)}>
                    <option value="">— unassigned —</option>
                    {employees.map((em) => <option key={em.id} value={em.id}>{em.name} ({em.role})</option>)}
                  </select>
                </Field>
              )}
            </FormPart>

            <FormPart title="Gold received">
              {number("fineness", "Fineness")}
              {number("touchValue", "Touch Value")}
              <Field label="Touch Type" className={f.touchType === "purity" ? undefined : "sm:col-span-2"}>
                <select className={selectClass} value={String(f.touchType ?? "half")} onChange={(e) => set("touchType", e.target.value)}>
                  <option value="half">Half Touch</option><option value="full">Full Touch</option><option value="purity">Purity</option>
                </select>
              </Field>
              {f.touchType === "purity" && number("customPurity", "Custom Purity %")}

              <div className="rounded-md bg-gold-soft p-4 sm:col-span-2">
                <div className="flex flex-wrap items-end gap-3">
                  <Field label={`Weight (g)${stage.key === "receiving" ? "" : " (Original)"}`} className="min-w-40 flex-1">
                    <DecimalInput
                      className={cn(numberClass, "h-12 bg-background text-2xl! font-semibold text-gold")}
                      placeholder="0.000" decimals={3} value={Number(f.weight ?? 0)} onChange={(n) => set("weight", n)}
                    />
                  </Field>
                  <Button type="button" variant="outline" className="h-12" aria-expanded={addOpen}
                    onClick={() => { setAddOpen((o) => !o); setAddResult(null); }}>
                    <Plus /> Add Weight
                  </Button>
                </div>
                {selected && Number(f.weight ?? 0) !== selected.weight && (
                  <p role="status" className="mt-2 text-[15px]">
                    Saved weight: <strong>{formatMeasuredWeight(selected.weight)} g</strong>. Changing the touch or fineness
                    recalculates the weight, without gold that was added later. Check it before you save.
                  </p>
                )}
                {addResult && <p role="status" className="mt-2 text-[15px] font-medium">{addResult}</p>}
                {addOpen && (
                  <div className="mt-4 grid gap-x-4 gap-y-3 border-t border-input pt-4 sm:grid-cols-2">
                    <Field label="Amount (g) *">
                      <DecimalInput className={cn(numberClass, "bg-background")} value={addAmount} onChange={setAddAmount} placeholder="0.000" decimals={3} />
                    </Field>
                    <Field label="Note (optional)">
                      <input className={cn(fieldClass, "bg-background")} value={addNote} onChange={(e) => setAddNote(e.target.value)} placeholder="Reason..." />
                    </Field>
                    {isLockedDue && (
                      <p className="text-[15px] sm:col-span-2">
                        Order already completed — this will reduce the customer&apos;s due by the added amount and log a payment.
                      </p>
                    )}
                    <div className="flex gap-2 sm:col-span-2">
                      <Button type="button" onClick={() => addWeightMutation.mutate()} disabled={addAmount <= 0 || addWeightMutation.isPending}>
                        {addWeightMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Add
                      </Button>
                      <Button type="button" variant="outline" onClick={() => { setAddOpen(false); setAddAmount(0); setAddNote(""); }}>
                        <X /> Cancel
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <Field label="Weight Remarks" className="sm:col-span-2">
                <input className={fieldClass} value={String(f.weightRemarks ?? "")} onChange={(e) => set("weightRemarks", e.target.value)} placeholder="Notes about the gold/weight..." />
              </Field>
            </FormPart>

            {/* Completion: Completed and Delivery */}
            {showCompletion && (
              <FormPart title="Finished work">
                {number("finalWeight", "Final Weight (Recv)")}
                {number("finishedWeight", "Finished Weight *")}
                {number("wastage", "Wastage *")}
                {number("totalWeight", "Total Weight")}
                <div className={cn("rounded-md p-4 sm:col-span-2", balance > 0.0005 ? "bg-gold-soft" : balance < -0.0005 ? "bg-sapphire-soft" : "bg-muted")}>
                  <div className="flex flex-wrap items-end gap-3">
                    <Field label="Balance" className="min-w-40 flex-1">
                      <DecimalInput
                        className={cn(numberClass, "h-12 bg-background text-2xl! font-semibold", balanceTone)}
                        placeholder="0.000" decimals={3} value={balance} onChange={(n) => set("balance", n)}
                      />
                    </Field>
                    <Button type="button" variant="outline" className="h-12" onClick={recomputeTotals}><RotateCcw /> Recompute</Button>
                  </div>
                  <p className={cn("mt-2 text-[15px] font-medium", balanceTone)}>{balLabel}</p>
                </div>
              </FormPart>
            )}

            {(showConfirm || showRemarks) && (
              <FormPart title={showConfirm ? "Status" : "Notes"}>
                <div className="space-y-4 sm:col-span-2">
                  {showConfirm && tick("processingConfirmed", "Processing confirmed (ready for Completed)")}
                  {showCompletion && tick("isRework", "Rework: send back to Pending")}
                  {showRemarks && (
                    <Field label="Remarks">
                      <textarea rows={2} className={cn(fieldClass, "h-auto min-h-20 resize-y py-2")} placeholder="Notes..."
                        value={String(f.remarks ?? "")} onChange={(e) => set("remarks", e.target.value)} />
                    </Field>
                  )}
                </div>
              </FormPart>
            )}

            {stage.key === "delivery" && (
              <FormPart title="Delivery">
                <Field label="Expected Delivery">
                  <input type="date" className={fieldClass} value={String(f.expectedDelivery ?? "")} onChange={(e) => set("expectedDelivery", e.target.value)} />
                </Field>
                <Field label="Delivery Status"><input readOnly className={readOnlyClass} value="Delivered" /></Field>
                {balance < 0 && <div className="sm:col-span-2">{tick("goldReturnedImmediately", "Gold returned to customer at delivery")}</div>}
              </FormPart>
            )}

            {/* Always in reach, however long the form is */}
            <div className="sticky -bottom-4 z-10 sm:-bottom-6 lg:-bottom-8 mt-8 border-t bg-background py-4">
              <div className="flex flex-wrap justify-between gap-3">
                <Button type="button" className="min-w-44" onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending || !!billNoError}>
                  {saveMutation.isPending ? <Loader2 className="animate-spin" /> : <Save />} Save changes
                </Button>
                <Button type="button" variant="outline" className="border-destructive text-destructive hover:text-destructive" onClick={() => setDeleteOpen(true)}>
                  <Trash2 /> Delete order
                </Button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* ═══ LIST ═══ */}
      <section aria-label={`${stage.label} orders`} className="order-1 min-w-0 xl:sticky xl:top-0 xl:order-2">
        <PanelHeading title={`${stage.label} orders`} count={filtered.length}>
          <SearchBox value={search} onChange={setSearch} placeholder="Search customer..." />
        </PanelHeading>
        <ListState loading={isLoading} empty={filtered.length === 0} title={`No ${stage.label.toLowerCase()} orders`}>
          <RowsTable compact cardsBelow={490} className="max-xl:max-h-[45dvh]">
            <thead>
              <tr>
                <th>Bill No</th>
                <th>Customer</th>
                <th>Date</th>
                <th>Model</th>
                {showCompletion
                  ? stage.key === "completed"
                    ? <><th className="num">Finished Wt</th><th className="num">Balance</th></>
                    : <><th>Expected</th><th>Gold Returned</th></>
                  : <th className="num">Weight</th>}
              </tr>
            </thead>
            <tbody>
              {filtered.map((o) => (
                <tr key={o.id} onClick={() => pick(o.id)} data-selected={o.id === selectedId} className="cursor-pointer">
                  <Cell label="Bill No" className="whitespace-nowrap" sub={<>Token {o.tokenNo}{o.phoneOrder && <span className="block">Phone order</span>}</>}>
                    <RowButton>{o.billNo}</RowButton>
                  </Cell>
                  <Cell label="Customer" sub={!showCompletion && (
                    <>{o.customer.city ?? "—"}{stage.key !== "receiving" && <span className="block tabular-nums">{o.customer.phone ?? "—"}</span>}</>
                  )}>
                    {o.customer.name}
                  </Cell>
                  <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={showCompletion ? undefined : format(new Date(o.recDate), "HH:mm")}>
                    {format(new Date(o.recDate), "dd/MM/yy")}
                  </Cell>
                  <Cell label="Model" sub={(stage.key === "pending" || stage.key === "processing") ? (
                    <>{o.employee?.name ?? "No employee"}{stage.key === "processing" && <span className="block">{o.processingConfirmed ? "✓ Confirmed" : "Not confirmed"}</span>}</>
                  ) : undefined}>
                    {o.model?.name ?? "—"}
                  </Cell>
                  {!showCompletion && (
                    <Cell label="Weight" num className="font-semibold text-gold"
                      sub={stage.key === "receiving" ? `Fineness ${o.fineness.toFixed(3)}` : `Final ${o.finalWeight.toFixed(3)}`}>
                      {stage.key === "receiving" && o.phoneOrder ? "—" : formatMeasuredWeight(o.weight)}
                    </Cell>
                  )}
                  {stage.key === "completed" && (
                    <>
                      <Cell label="Finished Wt" num sub={`Wastage ${o.wastage.toFixed(3)}`}>{o.finishedWeight?.toFixed(3) ?? "—"}</Cell>
                      <Cell label="Balance" num className={cn("font-semibold", dueTone(o.orderBalance ?? 0))}>{(o.orderBalance ?? 0).toFixed(3)}</Cell>
                    </>
                  )}
                  {stage.key === "delivery" && (
                    <>
                      <Cell label="Expected" className="whitespace-nowrap tabular-nums">{o.expectedDelivery ? format(new Date(o.expectedDelivery), "dd/MM/yy") : "—"}</Cell>
                      <Cell label="Gold Returned">{o.goldReturnedImmediately ? "✓ Returned" : (o.orderBalance ?? 0) < 0 ? "Pending" : "—"}</Cell>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </RowsTable>
        </ListState>
        {stage.key === "completed" && filtered.length > 0 && <DueKey />}
      </section>

      {/* Delete confirmation */}
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader><DialogTitle>Delete this order?</DialogTitle></DialogHeader>
          {selected && (
            <p className="text-[15px]">
              This will permanently delete Bill <strong>{selected.billNo}</strong>, Token <strong>{selected.tokenNo}</strong> ({selected.model?.name ?? "—"}). This cannot be undone.
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setDeleteOpen(false)}>Cancel</Button>
            <Button type="button" variant="destructive" onClick={() => deleteMutation.mutate()} disabled={deleteMutation.isPending}>
              {deleteMutation.isPending ? <Loader2 className="animate-spin" /> : <Trash2 />} Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export default function EditOrdersPage() {
  const [active, setActive] = useState<Stage>("receiving");
  const stage = STAGES.find((s) => s.key === active)!;
  return (
    <div>
      <h1 className="mb-5 text-[32px] font-semibold leading-tight">Edit Orders</h1>
      <StageTabs label="Order stages" tabs={STAGES.map((s) => ({ value: s.key, label: s.label }))} active={active} onChange={setActive} />
      <EditOrderTab key={active} stage={stage} />
    </div>
  );
}
