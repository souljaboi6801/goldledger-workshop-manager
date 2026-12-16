"use client";

import { useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, RotateCcw, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Form, FormField } from "@/components/ui/form";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";
import { Cell, Field, ListState, Notice, PanelHeading, RowsTable, dueTone, fieldClass, readOnlyClass } from "@/components/screen-parts";
import { cn } from "@/lib/utils";
import { useDueFormStore } from "@/lib/stores/due-form-store";
import { apiFetch, readError } from "@/lib/api";
import { savedText, sendAlert, type WhatsAppResult } from "@/lib/whatsapp-result";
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

/* A due is always shown with who owes, never the grams alone. */
function DueBox({ label, value }: { label: string; value: number | null }) {
  const { grams, side } = describeDue(value ?? 0);
  return (
    <div className={cn("rounded-md px-4 py-3", value === null ? "bg-muted" : { customer: "bg-gold-soft", shop: "bg-sapphire-soft", clear: "bg-muted" }[side])}>
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      {value === null ? (
        <p className="text-[28px] font-semibold leading-tight text-muted-foreground">—</p>
      ) : (
        <div className={dueTone(value)}>
          <p className="text-[28px] font-semibold leading-tight tabular-nums">{grams} g</p>
          <p className="text-sm font-medium">{{ customer: "Customer owes shop", shop: "Shop owes customer", clear: "Cleared" }[side]}</p>
        </div>
      )}
    </div>
  );
}

function DueCell({ label, value }: { label: string; value: number }) {
  const { grams, label: who } = describeDue(value);
  return <Cell label={label} num className={cn("font-semibold", dueTone(value))} sub={who}>{grams}</Cell>;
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
      return (await res.json()) as { newTotalDue: number; whatsapp?: WhatsAppResult; customerName?: string };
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
      const { label, grams } = describeDue(res?.newTotalDue ?? 0);
      toast.success(
        savedText(
          `Payment recorded. New total: ${label} ${grams}g`,
          res?.whatsapp,
          `✓ Payment recorded — WhatsApp confirmation sent to ${who}`
        )
      );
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
      const { message } = await sendAlert<{ message: string }>({ customerId, preview: true });
      setPreviewMsg(message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build preview");
      setPreviewOpen(false);
    } finally {
      setPreviewLoading(false);
    }
  };

  const alertMutation = useMutation({
    mutationFn: async (customMessage?: string) => {
      const { skipped } = await sendAlert<{ skipped?: boolean }>({ customerId, customMessage });
      if (skipped) throw new Error("This customer has no phone number on file");
    },
    onSuccess: () => {
      setPreviewOpen(false);
      qc.invalidateQueries({ queryKey: ["customers"] });
      toast.success(`WhatsApp alert sent to ${selectedCustomer?.name ?? "customer"}`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <section aria-label="Due">
      <div className="mb-8">
        <p className="text-[17px] font-medium text-muted-foreground">
          Customers owe shop{oweTotal > 0 ? `, across ${oweCustomers.length} customer${oweCustomers.length !== 1 ? "s" : ""}` : ": all clear"}
        </p>
        <p className={cn("text-[52px] font-semibold leading-[1.1] tabular-nums", dueTone(oweTotal))}>{oweTotal.toFixed(3)} g</p>
      </div>

      <div className="grid items-start gap-x-10 gap-y-12 xl:grid-cols-2">
        {/* ── Payment Form ── */}
        <div className="min-w-0">
          <PanelHeading title="Record payment" />
          {shopOwes && (
            <Notice tone="sapphire" className="mb-4">
              The shop owes this customer {describeDue(selectedBill?.remaining ?? currentDue).grams} g{selectedBill ? ` on Bill ${selectedBill.billNo}` : ""}. Use this form to record gold returned to them.
            </Notice>
          )}
          <Form {...form}>
            <div className="grid grid-cols-2 gap-x-3 gap-y-4">
              <FormField control={form.control} name="customerId" render={({ field }) => (
                <Field label="Name *" group className="col-span-2">
                  <Combobox
                    label="Name"
                    options={dueCustomers.map(c => ({
                      value: c.id,
                      label: `${c.name}${c.city ? ` — ${c.city}` : ""}`,
                      rightLabel: {
                        customer: `↑ ${describeDue(c.totalDue).grams}g owed to shop`,
                        shop: `↓ ${describeDue(c.totalDue).grams}g due from shop`,
                        clear: "0.000g in total, open bills",
                      }[describeDue(c.totalDue).side],
                      rightColor: {
                        customer: "var(--gold)", shop: "var(--sapphire)", clear: undefined,
                      }[describeDue(c.totalDue).side],
                    }))}
                    value={field.value}
                    onValueChange={field.onChange}
                    placeholder="Select customer with due..."
                    searchPlaceholder="Search customer..."
                    emptyMessage="No customers with due balance"
                  />
                </Field>
              )} />
              <Field label="Contact No">
                <input readOnly className={readOnlyClass} value={selectedCustomer?.phone ?? ""} />
              </Field>
              <Field label="Area">
                <input readOnly className={readOnlyClass} value={selectedCustomer?.city ?? ""} />
              </Field>

              {/* Before and after this payment, side by side */}
              <DueBox label="Current due (all bills)" value={customerId ? currentDue : null} />
              <DueBox label="Balance due (all bills)" value={customerId && !check.problem ? check.newDue : null} />

              {customerId && currentDue > 0 && (
                <Button type="button" variant="outline" className="col-span-2" onClick={openPreview} disabled={alertMutation.isPending || previewLoading}>
                  {alertMutation.isPending || previewLoading ? <Loader2 className="animate-spin" /> : <MessageSquare />}
                  Send WhatsApp Alert
                </Button>
              )}

              {/* The payment must go to one bill (no general payment) */}
              {customerId && (
                <Field label="Apply payment to order *" className="col-span-2"
                  error={orderError && "Please select which order this payment applies to"}>
                  {outstandingOrders.length === 0 ? (
                    <span className="block text-[15px]">No outstanding orders to apply this payment to.</span>
                  ) : (
                    <select
                      required
                      value={applyToOrderId}
                      onChange={(e) => { setApplyToOrderId(e.target.value); setOrderError(false); }}
                      className={cn(fieldClass, "cursor-pointer py-0")}
                    >
                      <option value="">— Select an order —</option>
                      {outstandingOrders.map((o) => (
                        <option key={o.id} value={o.id}>
                          Token #{o.tokenNo} — Bill {o.billNo} ({describeDue(o.remaining).label} {describeDue(o.remaining).grams}g)
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
              )}

              <FormField control={form.control} name="amountPaid" render={({ field }) => (
                <Field
                  label={shopOwes ? "Gold Returned to Customer (g) *" : "Update Due (Amount Paying) *"}
                  className="col-span-2"
                  error={check.problem}
                  hint={check.warning && <span className="font-medium text-gold">{check.warning}</span>}
                >
                  <DecimalInput className={cn(fieldClass, check.problem && "border-destructive")} placeholder="Enter amount" decimals={3}
                    value={field.value} onChange={(n) => field.onChange(n)} />
                </Field>
              )} />
              <FormField control={form.control} name="notes" render={({ field }) => (
                <Field label="Notes" className="col-span-2">
                  <input className={fieldClass} placeholder="Optional note..." {...field} />
                </Field>
              )} />
            </div>

            <div className="mt-6 flex gap-3">
              <Button
                type="button" className="flex-1"
                disabled={!canSubmit || paymentMutation.isPending}
                onClick={form.handleSubmit(v => {
                  if (!applyToOrderId) { setOrderError(true); return; }
                  paymentMutation.mutate(v);
                })}
              >
                {paymentMutation.isPending && <Loader2 className="animate-spin" />} Update
              </Button>
              <Button
                type="button" variant="outline"
                onClick={() => { form.reset({ customerId: "", amountPaid: 0, notes: "" }); setApplyToOrderId(""); setOrderError(false); }}
              >
                <RotateCcw /> Clear
              </Button>
            </div>
            {customerId && blocked && !check.problem && (
              <p className="mt-2 text-sm text-muted-foreground">{blocked}</p>
            )}
          </Form>
        </div>

        {/* ── Payment History ── */}
        <div className="min-w-0">
          <PanelHeading title="Payment history" />
          {selectedCustomer && (
            <p className="-mt-3 mb-4 text-[15px] text-muted-foreground">{selectedCustomer.name}, total of all bills</p>
          )}
          <ListState
            loading={!!customerId && histLoading}
            empty={!customerId || paymentHistory.length === 0}
            title={customerId ? "No payment history" : "Select a customer"}
          >
            <RowsTable>
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Prev. Due</th>
                  <th className="num">Paid</th>
                  <th className="num">Balance</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {paymentHistory.map((p) => (
                  <tr key={p.id}>
                    <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={format(new Date(p.paidAt), "HH:mm")}>{format(new Date(p.paidAt), "dd/MM/yy")}</Cell>
                    <DueCell label="Prev. Due" value={p.previousDue} />
                    <Cell label="Paid" num className="font-semibold" sub={p.balanceDue > p.previousDue ? "returned" : undefined}>{describeDue(p.amountPaid).grams}</Cell>
                    <DueCell label="Balance" value={p.balanceDue} />
                    <Cell label="Notes" className="text-muted-foreground">{p.notes ?? "—"}</Cell>
                  </tr>
                ))}
              </tbody>
            </RowsTable>
          </ListState>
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
    </section>
  );
}
