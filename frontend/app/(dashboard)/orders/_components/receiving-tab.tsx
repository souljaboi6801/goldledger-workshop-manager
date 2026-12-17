"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Plus, Save, X, RotateCcw, Printer, Trash2, CheckCircle, TriangleAlert, UserPlus, Pencil, Check } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormField } from "@/components/ui/form";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useReceivingFormStore } from "@/lib/stores/receiving-form-store";
import { PrintArea } from "@/components/print-area";
import { OrderBill, type BillOrder } from "@/components/order-bill";
import { calcWeight, formatMeasuredWeight } from "@/lib/weightCalc";
import { apiFetch, readError } from "@/lib/api";
import { Cell, Field, ListState, PanelHeading, RowsTable, SearchBox, StatusBadge, dueTone, fieldClass, readOnlyClass } from "@/components/screen-parts";
import { cn } from "@/lib/utils";
import { savedText, type WhatsAppResult } from "@/lib/whatsapp-result";

/* ─── Types ─────────────────────────────────────────────────────── */
interface Customer { id: string; customerCode: string | null; name: string; phone: string; city: string | null; totalDue: number; }
interface GoldModel { id: string; code?: string | null; name: string; }
interface Order {
  id: string; tokenNo: number; billNo: string; recDate: string;
  contactNo: string; customerId: string; modelId: string | null;
  weight: number; fineness: number; fullTouch: number; halfTouch: number;
  touchMode: string | null;
  touchValue: number | null; touchType: string | null; customPurity: number | null;
  length: string | null; lengthUnit: string; clip: string | null; phoneOrder: boolean;
  seal: string | null; finalWeight: number; balance: number; wastage: number;
  makingCharges: number; expectedDelivery: string | null; remarks: string | null;
  weightRemarks: string | null;
  status: string;
  customer: Customer; model: GoldModel | null;
}

type TouchType = "half" | "full" | "purity";

/* a single item queued under the shared token/bill before submitting. */
interface DraftItem {
  id: string;
  modelId: string;
  modelName: string;
  weight: number;
  fineness: number;
  touchValue: number;
  touchType: TouchType;
  customPurity: number;
  length: string;
  lengthUnit: string;
  clip: string;
  seal: string;
  finalWeight: number;
  wastage: number;
  makingCharges: number;
  phoneOrder: boolean;
  remarks: string;
  expectedDelivery: string;
}

interface NewCustomerForm {
  name: string;
  phone: string;
  city: string;
  address: string;
}


/* ─── Zod schema ─────────────────────────────────────────────────── */
const schema = z.object({
  tokenNo: z.number(),
  billNo: z.string(),
  contactNo: z.string().optional(),
  customerId: z.string().min(1, "Customer required"),
  modelId: z.string().optional(),
  weight: z.number().min(0),
  fineness: z.number().min(0),
  touchValue: z.number().min(0),
  touchType: z.enum(["half", "full", "purity"]),
  customPurity: z.number().min(0),
  length: z.string(),
  lengthUnit: z.enum(["INCH", "PIDI", "SIZE", "Plastic Size", "Steel Size"]),
  clip: z.string().optional(),
  phoneOrder: z.boolean(),
  seal: z.string().optional(),
  finalWeight: z.number().min(0),
  balance: z.number().min(0),
  wastage: z.number().min(0),
  makingCharges: z.number().min(0),
  expectedDelivery: z.string().optional(),
  remarks: z.string().optional(),
  weightRemarks: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

/* ─── Number field ───────────────────────────────────────────────── */
function NumField({
  form, name, label, placeholder = "0.000", decimals,
}: {
  form: ReturnType<typeof useForm<FormValues>>;
  name: keyof FormValues;
  label: string;
  placeholder?: string;
  decimals?: number;
}) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <Field label={label}>
          <DecimalInput
            className={fieldClass}
            placeholder={placeholder}
            decimals={decimals}
            value={field.value as number}
            onChange={(n) => field.onChange(n)}
          />
        </Field>
      )}
    />
  );
}

/* Touch summary for the orders table (handles new touchType + legacy half/full). */
function touchSummary(order: Order): string {
  const tt = order.touchType;
  const tv = order.touchValue ?? 0;
  if (tt === "purity" && tv > 0) return `P${order.customPurity ?? ""}: ${tv.toFixed(3)}`;
  if (tt === "full" && tv > 0) return `FT: ${tv.toFixed(3)}`;
  if (tt === "half" && tv > 0) return `HT: ${tv.toFixed(3)}`;
  // legacy fallback
  if (order.halfTouch > 0) return `HT: ${order.halfTouch.toFixed(3)}`;
  if (order.fullTouch > 0) return `FT: ${order.fullTouch.toFixed(3)}`;
  return "—";
}

function ReceivingRow({
  order, isSelected, count, isFirstOfToken, canDelete, onSelect, onDelete,
}: {
  order: Order;
  isSelected: boolean;
  count: number;
  isFirstOfToken: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  return (
    <tr onClick={onSelect} data-selected={isSelected} className="cursor-pointer">
      <Cell
        label="Bill No"
        className="whitespace-nowrap"
        sub={
          <>
            {isFirstOfToken ? "Token " : "↳ Token "}{order.tokenNo}
            {isFirstOfToken && count > 1 && <span className="block font-semibold text-foreground">{count} items</span>}
          </>
        }
      >
        {/* A real button, so the row can be opened with the keyboard. The click reaches the row. */}
        <button type="button" title="Edit this order" className="rounded-sm font-semibold outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          {order.billNo}
        </button>
      </Cell>
      <Cell label="Customer" className="font-medium" sub={order.customer.city ?? "—"}>{order.customer.name}</Cell>
      <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={format(new Date(order.recDate), "HH:mm")}>
        {format(new Date(order.recDate), "dd/MM/yy")}
      </Cell>
      <Cell label="Model">
        <span className="block">{order.model?.name ?? "—"}</span>
        <StatusBadge status={order.status} />
      </Cell>
      <Cell
        label="Weight" num className="font-semibold text-gold"
        sub={<>{touchSummary(order)}<span className="block">Fineness {order.fineness.toFixed(3)}</span></>}
      >
        {formatMeasuredWeight(order.weight)}
      </Cell>
      <td className="act">
        {canDelete && (
          <Button
            type="button" variant="ghost" size="icon" title="Delete order" aria-label={`Delete order ${order.billNo}`}
            className="text-muted-foreground hover:text-destructive"
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
          >
            <Trash2 />
          </Button>
        )}
      </td>
    </tr>
  );
}

/* ══════════════════════════════════════════════════════════════════ */
export function ReceivingTab() {
  const qc = useQueryClient();
  /* FIX 10: restore the in-progress form snapshot kept in memory across tab switches */
  const persistedRef = useRef(useReceivingFormStore.getState());
  const [now, setNow] = useState(new Date());
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(() => persistedRef.current.selectedOrderId);
  const [searchTerm, setSearchTerm] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  /* track when the user has manually overridden the auto-calculated weight */
  const [weightManuallyEdited, setWeightManuallyEdited] = useState(() => persistedRef.current.weightManuallyEdited);
  /* items queued under the current token/bill */
  const [draftItems, setDraftItems] = useState<DraftItem[]>(() => (persistedRef.current.draftItems as DraftItem[]) ?? []);
  /* FIX 8: duplicate bill-number validation */
  const [billNoError, setBillNoError] = useState("");
  const [billNoChecking, setBillNoChecking] = useState(false);
  /* FIX 5: typeable Customer ID lookup */
  const [customerCodeInput, setCustomerCodeInput] = useState("");
  const [customerIdError, setCustomerIdError] = useState("");
  /* create-customer modal */
  /* The Shop Assistant filled the form for a new customer: the add box opens with the name. */
  const [createOpen, setCreateOpen] = useState(() => Boolean(persistedRef.current.newCustomerName));
  const [newCustomer, setNewCustomer] = useState<NewCustomerForm>(() => ({
    name: persistedRef.current.newCustomerName ?? "", phone: "", city: "", address: "",
  }));
  useEffect(() => { useReceivingFormStore.getState().setNewCustomerName(null); }, []);
  /* create-model modal (inline from the Model dropdown) */
  const [createModelOpen, setCreateModelOpen] = useState(false);
  const [newModelName, setNewModelName] = useState("");
  /* create-customer-from-phone inline prompt (Part 3) */
  const [showCreateFromPhone, setShowCreateFromPhone] = useState(false);
  /* draft-cart re-edit (Part 2) */
  const [editingDraftItemId, setEditingDraftItemId] = useState<string | null>(null);

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  /* ── Queries ── */
  const { data: nextTokenData, refetch: refetchNextToken } = useQuery({
    queryKey: ["next-token"],
    queryFn: async () => {
      const res = await apiFetch("/orders/next-token");
      if (!res.ok) throw new Error("Failed");
      return (await res.json()) as { nextToken: number };
    },
    staleTime: 0,
  });

  const { data: customersData = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=500");
      const j = await res.json();
      return (j.data ?? []) as Customer[];
    },
  });

  const { data: modelsData = [] } = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const res = await apiFetch("/models");
      const j = await res.json();
      return (j.data ?? []) as GoldModel[];
    },
  });

  const { data: ordersData = [], isLoading: ordersLoading } = useQuery({
    queryKey: ["orders", "receiving-table"],
    queryFn: async () => {
      const [r1, r2] = await Promise.all([
        apiFetch("/orders?status=receiving").then(r => r.json()),
        apiFetch("/orders?status=pending").then(r => r.json()),
      ]);
      const combined = [...(r1.data ?? []), ...(r2.data ?? [])] as Order[];
      return combined.sort((a, b) => b.tokenNo - a.tokenNo);
    },
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: (persistedRef.current.values as FormValues) ?? {
      tokenNo: 1, billNo: "", contactNo: "", customerId: "",
      modelId: "", weight: 0, fineness: 0, touchValue: 0, touchType: "half", customPurity: 0,
      length: "", lengthUnit: "INCH", clip: "", phoneOrder: false, seal: "",
      finalWeight: 0, balance: 0, wastage: 0, makingCharges: 0,
      expectedDelivery: "", remarks: "", weightRemarks: "",
    },
  });

  const weight = useWatch({ control: form.control, name: "weight" });
  const fineness = useWatch({ control: form.control, name: "fineness" });
  const touchValue = useWatch({ control: form.control, name: "touchValue" });
  const touchType = useWatch({ control: form.control, name: "touchType" });
  const customPurity = useWatch({ control: form.control, name: "customPurity" });
  const phoneOrder = useWatch({ control: form.control, name: "phoneOrder" });

  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => { setIsMounted(true); }, []);

  /* Auto-calculate WEIGHT from fineness + touch — unless the user has manually
     overridden it, or this is a phone order.
       Half:   Weight = (touchValue * 99.5) / fineness
       Full:   Weight = (touchValue * 99.9) / fineness
       Purity: Weight = (touchValue * customPurity) / fineness */
  useEffect(() => {
    if (phoneOrder || weightManuallyEdited) return;
    const fin = fineness || 0;
    const val = touchValue || 0;
    if (fin === 0 || val === 0) return;
    // 0 while the purity is still missing: never keep the weight of the old touch type.
    form.setValue("weight", calcWeight(val, fin, touchType, customPurity));
  }, [touchValue, touchType, customPurity, fineness, phoneOrder, weightManuallyEdited, form]);

  /* manual weight entry */
  const handleWeightChange = (n: number) => {
    form.setValue("weight", n);
    setWeightManuallyEdited(true);
  };
  const handleWeightReset = () => setWeightManuallyEdited(false);
  /* New measurements always give a new weight, also after a typed weight or when editing a
     saved or queued item. A weight typed after this is kept. */
  const measureChanged = <T,>(save: (value: T) => void) => (value: T) => {
    setWeightManuallyEdited(false);
    save(value);
  };

  /* phone orders disable + clear the measurement fields */
  useEffect(() => {
    if (phoneOrder) {
      form.setValue("fineness", 0);
      form.setValue("touchValue", 0);
      form.setValue("touchType", "half");
      form.setValue("customPurity", 0);
      form.setValue("weight", 0);
      setWeightManuallyEdited(false);
    }
  }, [phoneOrder, form]);

  /* PART 1 + 2: multi-item gold-batch lock.
     Once the first item is queued under this bill, the gold-batch fields
     (fineness, touch, weight, phone-order) lock to the first item's values for every
     subsequent item — they all come from the same physical gold. Editing an existing
     order (selectedOrderId) is exempt. Unlocks only on CLEAR ALL (which empties drafts). */
  const isLockedAfterFirstItem = draftItems.length > 0 && !selectedOrderId;
  /* gold-batch measurement fields are read-only when EITHER it's a phone order OR
     a multi-item lock is active (after the first item is queued). */
  const lockMeasure = phoneOrder || isLockedAfterFirstItem;
  /* PART 1 + 3: customer details and the bill-level expected-delivery date lock once
     the first item is queued (one customer / one promised date per bill). */
  const isCustomerLocked = isLockedAfterFirstItem;

  useEffect(() => {
    if (draftItems.length > 0 && !selectedOrderId) {
      const first = draftItems[0];
      form.setValue("fineness", first.fineness);
      form.setValue("touchType", first.touchType);
      form.setValue("touchValue", first.touchValue);
      form.setValue("customPurity", first.customPurity);
      form.setValue("weight", first.weight);
      form.setValue("phoneOrder", first.phoneOrder);
      // Keep the locked weight fixed (don't let the auto-calc effect overwrite it).
      setWeightManuallyEdited(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftItems.length, selectedOrderId]);

  useEffect(() => {
    // Keep the restored token when returning to a persisted in-progress form.
    if (persistedRef.current.hydrated) return;
    if (nextTokenData && !selectedOrderId) form.setValue("tokenNo", nextTokenData.nextToken);
  }, [nextTokenData, selectedOrderId, form]);

  /* FIX 10: mirror form + draft state into the in-memory store so it survives
     navigating away to another tab/page and back (session-only persistence). */
  useEffect(() => {
    const sub = form.watch((v) => useReceivingFormStore.getState().setValues(v as Record<string, unknown>));
    return () => sub.unsubscribe();
  }, [form]);
  useEffect(() => { useReceivingFormStore.getState().setDraftItems(draftItems); }, [draftItems]);
  useEffect(() => { useReceivingFormStore.getState().setSelectedOrderId(selectedOrderId); }, [selectedOrderId]);
  useEffect(() => { useReceivingFormStore.getState().setWeightManuallyEdited(weightManuallyEdited); }, [weightManuallyEdited]);

  /* FIX 8: debounced duplicate bill-number check (skipped once a multi-item draft
     is in progress — those intentionally share one already-validated bill). */
  const billNoForCheck = form.watch("billNo");
  useEffect(() => {
    if (!billNoForCheck || draftItems.length > 0 || selectedOrderId) {
      setBillNoError("");
      return;
    }
    const timer = setTimeout(async () => {
      setBillNoChecking(true);
      try {
        const res = await apiFetch(`/orders/check-bill?billNo=${encodeURIComponent(billNoForCheck)}`);
        const data = await res.json();
        setBillNoError(data.exists ? `Bill number already used for ${data.customerName ?? "another order"}` : "");
      } catch {
        setBillNoError("");
      } finally {
        setBillNoChecking(false);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [billNoForCheck, draftItems.length, selectedOrderId]);

  /* resetForm() — fully resets, fetches a fresh token, clears bill (manual entry) */
  const resetForm = useCallback(async () => {
    setSelectedOrderId(null);
    setWeightManuallyEdited(false);
    setCustomerCodeInput("");
    setCustomerIdError("");
    const { data: fresh } = await refetchNextToken();
    form.reset({
      tokenNo: fresh?.nextToken ?? nextTokenData?.nextToken ?? 1,
      billNo: "",
      contactNo: "", customerId: "", modelId: "", weight: 0, fineness: 0,
      touchValue: 0, touchType: "half", customPurity: 0, length: "", lengthUnit: "INCH", clip: "",
      phoneOrder: false, seal: "", finalWeight: 0, balance: 0, wastage: 0,
      makingCharges: 0, expectedDelivery: "", remarks: "",
    });
  }, [form, nextTokenData?.nextToken, refetchNextToken]);

  /* clear ONLY the item-specific fields, keep customer + token + bill */
  const clearItemFields = useCallback(() => {
    form.setValue("modelId", "");
    form.setValue("weight", 0);
    form.setValue("fineness", 0);
    form.setValue("touchValue", 0);
    form.setValue("touchType", "half");
    form.setValue("customPurity", 0);
    form.setValue("length", "");
    form.setValue("lengthUnit", "INCH");
    form.setValue("clip", "");
    form.setValue("seal", "");
    form.setValue("finalWeight", 0);
    form.setValue("wastage", 0);
    form.setValue("makingCharges", 0);
    form.setValue("phoneOrder", false);
    form.setValue("remarks", "");
    form.setValue("expectedDelivery", "");
    setWeightManuallyEdited(false);
  }, [form]);

  const fillCustomer = useCallback((c: Customer) => {
    form.setValue("customerId", c.id);
    form.setValue("contactNo", c.phone ?? "");
    setCustomerCodeInput(c.customerCode ?? "");
    setCustomerIdError("");
  }, [form]);

  /* open the create-customer modal pre-filled with the typed name */
  const openCreateCustomer = useCallback((searchText: string) => {
    setNewCustomer({ name: searchText, phone: "", city: "", address: "" });
    setCreateOpen(true);
  }, []);

  /* PART 3: open the create-customer modal pre-filled with the typed phone number */
  const openCreateCustomerFromPhone = useCallback((phone: string) => {
    setNewCustomer({ name: "", phone, city: "", address: "" });
    setCreateOpen(true);
  }, []);

  const createCustomerMutation = useMutation({
    mutationFn: async (payload: NewCustomerForm) => {
      const res = await apiFetch("/customers", {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const err = (await res.json()).error;
        throw new Error(typeof err === "string" ? err : "Failed to create customer");
      }
      return (await res.json()).data as Customer;
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["customers"] });
      fillCustomer(created);
      setCreateOpen(false);
      setShowCreateFromPhone(false);
      toast.success(`Customer #${created.customerCode ?? ""} created and selected`);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSaveNewCustomer = () => {
    if (!newCustomer.name.trim() || !newCustomer.city.trim()) {
      toast.error("Name and area are required");
      return;
    }
    createCustomerMutation.mutate(newCustomer);
  };

  /* inline create-model (from the Model dropdown) */
  const openCreateModel = useCallback((searchText: string) => {
    setNewModelName(searchText);
    setCreateModelOpen(true);
  }, []);

  const createModelMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await apiFetch("/models", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      if (!res.ok) {
        const err = (await res.json()).error;
        throw new Error(typeof err === "string" ? err : "Failed to create model");
      }
      return (await res.json()).data as GoldModel;
    },
    onSuccess: (created) => {
      qc.invalidateQueries({ queryKey: ["models"] });
      form.setValue("modelId", created.id);
      setCreateModelOpen(false);
      toast.success("Model created and selected");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSaveNewModel = () => {
    if (!newModelName.trim()) { toast.error("Model name is required"); return; }
    createModelMutation.mutate(newModelName.trim());
  };

  const handleContactChange = (phone: string) => {
    form.setValue("contactNo", phone);
    const found = customersData.find((c: Customer) => c.phone === phone);
    if (found) fillCustomer(found);
  };

  const handleCustomerSelect = (id: string) => {
    const found = customersData.find((c: Customer) => c.id === id);
    if (found) fillCustomer(found);
  };

  const selectedCustomerId = useWatch({ control: form.control, name: "customerId" });
  const selectedCustomer = customersData.find(c => c.id === selectedCustomerId);
  const contactNoValue = useWatch({ control: form.control, name: "contactNo" });

  /* PART 3: debounced phone lookup — auto-fill an existing customer, or offer to
     create a new one when the typed number matches nobody. */
  useEffect(() => {
    const phone = (contactNoValue ?? "").trim();
    if (phone.length < 10 || selectedCustomerId) { setShowCreateFromPhone(false); return; }
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch(`/customers/by-phone/${encodeURIComponent(phone)}`);
        const data = await res.json();
        if (data && data.id) { fillCustomer(data as Customer); setShowCreateFromPhone(false); }
        else setShowCreateFromPhone(true);
      } catch { setShowCreateFromPhone(false); }
    }, 500);
    return () => clearTimeout(t);
  }, [contactNoValue, selectedCustomerId, fillCustomer]);

  /* FIX 5: debounced Customer ID (code) lookup → auto-fills the customer */
  useEffect(() => {
    const code = customerCodeInput.trim();
    if (!code || code === (selectedCustomer?.customerCode ?? "")) { setCustomerIdError(""); return; }
    const t = setTimeout(async () => {
      try {
        const res = await apiFetch(`/customers/by-code/${encodeURIComponent(code)}`);
        const data = await res.json();
        if (data && data.id) fillCustomer(data as Customer);
        else setCustomerIdError("No customer found with this ID");
      } catch { setCustomerIdError(""); }
    }, 500);
    return () => clearTimeout(t);
  }, [customerCodeInput, selectedCustomer?.customerCode, fillCustomer]);

  const tokenDisplay = String(form.watch("tokenNo")).padStart(3, "0");
  const billNoValue = form.watch("billNo");

  /* ── Mutations ── */
  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<FormValues> }) => {
      const res = await apiFetch(`/orders/${id}`, {
        method: "PUT",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order updated");
      await resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* submit ALL draft items under one shared token/bill */
  const bulkMutation = useMutation({
    mutationFn: async () => {
      const v = form.getValues();
      const res = await apiFetch("/orders/bulk-submit", {
        method: "POST",
        body: JSON.stringify({
          customerId: v.customerId,
          tokenNo: v.tokenNo,
          billNo: v.billNo,
          contactNo: v.contactNo,
          recDate: new Date().toISOString(),
          weightRemarks: v.weightRemarks || null,
          items: draftItems.map((d) => ({
            modelId: d.modelId || null,
            weight: d.weight, fineness: d.fineness,
            touchValue: d.touchValue, touchType: d.touchType,
            customPurity: d.touchType === "purity" ? d.customPurity : null,
            length: d.length, lengthUnit: d.lengthUnit,
            clip: d.clip, seal: d.seal,
            finalWeight: d.finalWeight, wastage: d.wastage,
            makingCharges: d.makingCharges, phoneOrder: d.phoneOrder,
            remarks: d.remarks,
            // PER-ITEM expected delivery (no longer locked to the first item's date).
            expectedDelivery: d.expectedDelivery || null,
          })),
        }),
      });
      if (!res.ok) throw new Error(await readError(res));
      return (await res.json()) as { count: number; whatsapp?: WhatsAppResult };
    },
    onSuccess: async (data) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["next-token"] });
      const base = `${data.count} item${data.count === 1 ? "" : "s"} submitted`;
      toast.success(savedText(base, data.whatsapp, `${base} and WhatsApp confirmation sent`));
      setDraftItems([]);
      await resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* DELETE mutation */
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/orders/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: async (_, deletedId) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order deleted successfully");
      if (selectedOrderId === deletedId) await resetForm();
      setDeleteTarget(null);
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setDeleteTarget(null);
    },
  });

  const handleRowClick = (order: Order) => {
    setSelectedOrderId(order.id);
    setWeightManuallyEdited(true); // keep the stored weight as-is when editing
    setCustomerCodeInput(order.customer?.customerCode ?? "");
    setCustomerIdError("");
    /* derive the unified touch fields from new columns, falling back to legacy */
    const tType: TouchType =
      order.touchType === "full" || order.touchType === "purity" || order.touchType === "half"
        ? order.touchType
        : order.fullTouch > 0 ? "full" : "half";
    const tVal =
      order.touchValue && order.touchValue > 0
        ? order.touchValue
        : order.halfTouch > 0 ? order.halfTouch : order.fullTouch > 0 ? order.fullTouch : 0;
    form.reset({
      tokenNo: order.tokenNo, billNo: order.billNo, contactNo: order.contactNo,
      customerId: order.customerId, modelId: order.modelId ?? "",
      weight: order.weight, fineness: order.fineness,
      touchValue: tVal, touchType: tType, customPurity: order.customPurity ?? 0,
      length: order.length ?? "",
      lengthUnit: order.lengthUnit as "INCH" | "PIDI" | "SIZE" | "Plastic Size" | "Steel Size",
      clip: order.clip ?? "", phoneOrder: order.phoneOrder, seal: order.seal ?? "",
      finalWeight: order.finalWeight, balance: order.balance, wastage: order.wastage,
      makingCharges: order.makingCharges,
      expectedDelivery: order.expectedDelivery ? order.expectedDelivery.split("T")[0] : "",
      remarks: order.remarks ?? "",
      weightRemarks: order.weightRemarks ?? "",
    });
  };

  const validateItem = (v: FormValues): boolean => {
    if (!v.phoneOrder && (!v.weight || v.weight <= 0)) {
      toast.error("Enter a weight, or mark it as a Phone Order");
      return false;
    }
    return true;
  };

  /* queue the current form values as a draft item */
  const handleAddItem = () => {
    const v = form.getValues();
    if (!v.billNo || !v.billNo.trim()) { toast.error("Enter a bill number first"); return; }
    if (!v.customerId) { toast.error("Select a customer first"); return; }
    if (!validateItem(v)) return;
    const model = modelsData.find((m) => m.id === v.modelId);
    setDraftItems((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        modelId: v.modelId ?? "",
        modelName: model?.name ?? "—",
        weight: v.weight, fineness: v.fineness,
        touchValue: v.touchValue, touchType: v.touchType, customPurity: v.customPurity,
        length: v.length, lengthUnit: v.lengthUnit,
        clip: v.clip ?? "", seal: v.seal ?? "",
        finalWeight: v.finalWeight, wastage: v.wastage,
        makingCharges: v.makingCharges, phoneOrder: v.phoneOrder,
        remarks: v.remarks ?? "",
        expectedDelivery: v.expectedDelivery ?? "",
      },
    ]);
    clearItemFields();
    setEditingDraftItemId(null);
  };

  const handleRemoveDraft = (id: string) => {
    setDraftItems((prev) => prev.filter((d) => d.id !== id));
  };

  /* PART 2: load a queued item back into the form for correction. It's pulled out of
     the cart and re-added when the user clicks UPDATE ITEM. */
  const handleEditDraftItem = (item: DraftItem) => {
    form.setValue("modelId", item.modelId);
    form.setValue("fineness", item.fineness);
    form.setValue("touchType", item.touchType);
    form.setValue("touchValue", item.touchValue);
    form.setValue("customPurity", item.customPurity);
    form.setValue("weight", item.weight);
    form.setValue("length", item.length);
    form.setValue("lengthUnit", item.lengthUnit as "INCH" | "PIDI" | "SIZE" | "Plastic Size" | "Steel Size");
    form.setValue("clip", item.clip);
    form.setValue("seal", item.seal);
    form.setValue("finalWeight", item.finalWeight);
    form.setValue("wastage", item.wastage);
    form.setValue("makingCharges", item.makingCharges);
    form.setValue("phoneOrder", item.phoneOrder);
    form.setValue("remarks", item.remarks);
    setWeightManuallyEdited(true); // keep the stored weight; don't auto-recalc
    setDraftItems((prev) => prev.filter((d) => d.id !== item.id));
    setEditingDraftItemId(item.id);
  };

  const handleCancelEditDraftItem = () => {
    setEditingDraftItemId(null);
    clearItemFields();
  };

  const handleBulkSubmit = () => {
    const v = form.getValues();
    if (!v.billNo || !v.billNo.trim()) { toast.error("Enter a bill number first"); return; }
    if (!v.customerId) { toast.error("Select a customer first"); return; }
    if (draftItems.length === 0) { toast.error("Add at least one item"); return; }
    bulkMutation.mutate();
  };

  const handleClearAll = async () => {
    setDraftItems([]);
    setClearAllOpen(false);
    await resetForm();
  };

  const onSave = form.handleSubmit((v) => {
    if (selectedOrderId && validateItem(v)) {
      updateMutation.mutate({
        id: selectedOrderId,
        data: {
          ...v,
          customPurity: v.touchType === "purity" ? v.customPurity : null,
        } as Partial<FormValues>,
      });
    }
  });

  const filteredOrders = ordersData.filter(o =>
    o.customer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  /* how many rows share each token (for grouped display) */
  const tokenCounts = filteredOrders.reduce<Record<number, number>>((acc, o) => {
    acc[o.tokenNo] = (acc[o.tokenNo] ?? 0) + 1;
    return acc;
  }, {});
  const seenTokens = new Set<number>();

  const billBlocked = !!billNoError || billNoChecking;
  const due = selectedCustomer ? selectedCustomer.totalDue : null;
  const dueHint =
    due === null ? "Select customer first"
      : due > 0 ? "↑ Customer owes shop"
      : due < 0 ? "↓ Shop owes customer"
      : "✓ No due";

  /* ════════════════════════════════════════════════════════════════ */
  return (
    <div className="grid items-start gap-x-10 gap-y-12 xl:grid-cols-2">

      {/* ═══ LEFT: FORM ═══ */}
      <section aria-label={selectedOrderId ? "Edit order" : "New order"} className="@container min-w-0">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-x-4">
          <h2 className="text-xl font-semibold">{selectedOrderId ? "Edit order" : "New order"}</h2>
          <p className="text-[15px] tabular-nums text-muted-foreground">
            Rec. date {isMounted && format(now, "dd MMM yyyy HH:mm:ss")}
          </p>
        </div>

        <Form {...form}>
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 @lg:grid-cols-4">
            {/* Bill No: typed by hand, checked for duplicates */}
            <Field label="Bill No *">
              <span className="relative block">
                <input
                  type="text"
                  value={isMounted ? billNoValue : ""}
                  onChange={(e) => form.setValue("billNo", e.target.value)}
                  placeholder="Enter bill no"
                  aria-invalid={!!billNoError}
                  className={cn(fieldClass, "font-semibold placeholder:font-normal", billNoError && "border-destructive")}
                />
                {billNoChecking && <Loader2 className="absolute right-3 top-3 h-4 w-4 animate-spin text-muted-foreground" />}
              </span>
            </Field>
            <Field label="Token">
              <input readOnly className={cn(readOnlyClass, "font-semibold")} value={tokenDisplay} />
            </Field>
            <FormField control={form.control} name="contactNo" render={({ field }) => (
              <Field label="Contact No *">
                <input {...field}
                  inputMode="tel"
                  disabled={isCustomerLocked}
                  onChange={(e) => { field.onChange(e.target.value); handleContactChange(e.target.value); }}
                  className={fieldClass} placeholder="Phone number" />
              </Field>
            )} />
            <Field label="Customer ID" error={customerIdError}>
              <input
                value={customerCodeInput}
                disabled={isCustomerLocked}
                onChange={(e) => setCustomerCodeInput(e.target.value)}
                placeholder="Type ID"
                aria-invalid={!!customerIdError}
                className={cn(fieldClass, customerIdError && "border-destructive")}
              />
            </Field>

            {billNoError && (
              <p role="alert" className="col-span-full -mt-2 flex items-center gap-1.5 text-sm font-medium text-destructive">
                <TriangleAlert className="h-4 w-4 shrink-0" /> {billNoError}
              </p>
            )}
            {/* Offer to create a customer from an unrecognised phone number */}
            {showCreateFromPhone && (contactNoValue ?? "").trim().length >= 10 && (
              <Button
                type="button" variant="secondary"
                className="col-span-full h-auto min-h-10 justify-start whitespace-normal text-left"
                onClick={() => openCreateCustomerFromPhone((contactNoValue ?? "").trim())}
              >
                <UserPlus /> No customer found. Click to create new with phone {(contactNoValue ?? "").trim()}
              </Button>
            )}

            <FormField control={form.control} name="customerId" render={({ field }) => (
              <Field label="Name *" group className="col-span-2">
                <Combobox
                  label="Name"
                  options={customersData.map((c: Customer) => ({
                    value: c.id,
                    label: `${c.name}${c.city ? ` — ${c.city}` : ""}`,
                    rightLabel: c.customerCode ? `ID ${c.customerCode}` : undefined,
                  }))}
                  value={field.value}
                  disabled={isCustomerLocked}
                  onValueChange={(id) => { field.onChange(id); handleCustomerSelect(id); }}
                  placeholder="Search customer..."
                  searchPlaceholder="Type name or area..."
                  onCreateNew={openCreateCustomer}
                />
              </Field>
            )} />
            <Field label="Area" className="col-span-2">
              <input readOnly className={readOnlyClass} value={selectedCustomer?.city ?? ""} placeholder="Auto-filled" />
            </Field>
            {isCustomerLocked && (
              <p className="col-span-full -mt-2 text-sm text-muted-foreground">
                Customer locked for this bill. Click Clear all to start a new customer or bill.
              </p>
            )}

            <FormField control={form.control} name="modelId" render={({ field }) => (
              <Field label="Model" group className="col-span-2">
                <Combobox
                  label="Model"
                  options={modelsData.map((m: GoldModel) => ({ value: m.id, label: m.name }))}
                  value={field.value ?? ""}
                  onValueChange={field.onChange}
                  placeholder="Select model..."
                  searchPlaceholder="Search model..."
                  onCreateNew={openCreateModel}
                />
              </Field>
            )} />
            {/* Phone Order stays directly above Fineness: it switches the measurements off */}
            <FormField control={form.control} name="phoneOrder" render={({ field }) => (
              <div className="col-span-2 flex items-end">
                <label className={cn(
                  "flex h-10 w-full items-center gap-3 rounded-md border border-input px-3 text-[15px] font-medium",
                  isLockedAfterFirstItem ? "cursor-not-allowed bg-muted text-muted-foreground" : "cursor-pointer"
                )}>
                  <Checkbox checked={field.value} onCheckedChange={field.onChange} disabled={isLockedAfterFirstItem} />
                  Phone Order
                </label>
              </div>
            )} />
            {(phoneOrder || isLockedAfterFirstItem) && (
              <p className="col-span-full -mt-2 text-sm text-muted-foreground">
                {isLockedAfterFirstItem ? "Locked to match first item in this bill" : "Measurements disabled for phone orders"}
              </p>
            )}

            <FormField control={form.control} name="fineness" render={({ field }) => (
              <Field label="Fineness *">
                <DecimalInput
                  placeholder={phoneOrder ? "Disabled" : "e.g. 92.000"}
                  disabled={lockMeasure}
                  decimals={3}
                  className={fieldClass}
                  value={field.value as number}
                  onChange={measureChanged(field.onChange)}
                />
              </Field>
            )} />
            <FormField control={form.control} name="touchValue" render={({ field }) => (
              <Field label="Touch / Purity">
                <DecimalInput
                  placeholder={phoneOrder ? "Disabled" : "Touch value"}
                  disabled={lockMeasure}
                  decimals={3}
                  className={fieldClass}
                  value={field.value as number}
                  onChange={measureChanged(field.onChange)}
                />
              </Field>
            )} />
            <FormField control={form.control} name="touchType" render={({ field }) => (
              <Field label="Type" group className={touchType === "purity" && !phoneOrder ? undefined : "col-span-2"}>
                <Select value={field.value} onValueChange={(v) => { if (v && v !== field.value) measureChanged(field.onChange)(v); }} disabled={lockMeasure}>
                  <SelectTrigger aria-label="Type" className="text-[15px] disabled:bg-muted disabled:opacity-100">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="half">Half Touch</SelectItem>
                    <SelectItem value="full">Full Touch</SelectItem>
                    <SelectItem value="purity">Purity</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            )} />
            {touchType === "purity" && !phoneOrder && (
              <FormField control={form.control} name="customPurity" render={({ field }) => (
                <Field label="Custom Purity %">
                  <DecimalInput
                    placeholder="e.g. 99.700"
                    disabled={isLockedAfterFirstItem}
                    decimals={3}
                    className={fieldClass}
                    value={field.value as number}
                    onChange={measureChanged(field.onChange)}
                  />
                </Field>
              )} />
            )}

            {/* Weight: calculated, but can be typed over. The figure that matters most on this form. */}
            <div className={cn("col-span-full flex items-center gap-3 rounded-md px-4 py-3", lockMeasure ? "bg-muted" : "bg-gold-soft")}>
              <div className="min-w-0 flex-1">
                <label htmlFor="receiving-weight" className="block text-[17px] font-semibold">Weight (g)</label>
                <p className="text-sm text-muted-foreground">
                  {isLockedAfterFirstItem
                    ? "Locked to match first item in this bill (same gold batch)"
                    : phoneOrder
                    ? "Disabled for phone order"
                    : weightManuallyEdited
                    ? "Manually edited. Press ↺ to recalculate from touch values."
                    : "Auto-calculates from touch values. You can type over it."}
                </p>
              </div>
              <DecimalInput
                id="receiving-weight"
                placeholder="0.000"
                disabled={lockMeasure}
                decimals={3}
                className={cn(
                  "h-14 w-36 rounded-md bg-transparent px-2 text-right text-[34px] font-semibold tabular-nums outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed @lg:w-44 @lg:text-[42px]",
                  lockMeasure ? "text-muted-foreground" : "text-gold"
                )}
                value={weight}
                onChange={handleWeightChange}
              />
              <Button
                type="button" variant="ghost" size="icon" className="shrink-0"
                title="Recalculate from touch values" aria-label="Recalculate from touch values"
                onClick={handleWeightReset} disabled={lockMeasure}
              >
                <RotateCcw />
              </Button>
            </div>

            {/* Weight Remarks — stays on the bill from Receiving through Delivery */}
            <FormField control={form.control} name="weightRemarks" render={({ field }) => (
              <Field label="Weight Remarks" className="col-span-full">
                <input className={fieldClass} placeholder="Notes about the gold/weight..."
                  value={field.value ?? ""} onChange={(e) => field.onChange(e.target.value)} />
              </Field>
            )} />

            <FormField control={form.control} name="length" render={({ field }) => (
              <Field label="Length">
                <input type="text" className={fieldClass} placeholder="e.g. 12.5+12.5"
                  value={(field.value as string) ?? ""}
                  onChange={(e) => field.onChange(e.target.value)} />
              </Field>
            )} />
            <FormField control={form.control} name="lengthUnit" render={({ field }) => (
              <Field label="Unit" group>
                <Select onValueChange={field.onChange} value={field.value}>
                  <SelectTrigger aria-label="Unit" className="text-[15px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="INCH">INCH</SelectItem>
                    <SelectItem value="PIDI">PIDI</SelectItem>
                    <SelectItem value="SIZE">SIZE</SelectItem>
                    <SelectItem value="Plastic Size">Plastic Size</SelectItem>
                    <SelectItem value="Steel Size">Steel Size</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            )} />
            <FormField control={form.control} name="clip" render={({ field }) => (
              <Field label="Clip"><input className={fieldClass} {...field} /></Field>
            )} />
            <FormField control={form.control} name="seal" render={({ field }) => (
              <Field label="Seal"><input className={fieldClass} placeholder="e.g. 916 TR" {...field} /></Field>
            )} />

            <NumField form={form} name="finalWeight" label="Final Weight" decimals={3} />
            {/* The selected customer's current due (read-only, in grams) */}
            <Field label="Previous Due">
              <input
                readOnly
                placeholder="0.000"
                value={due === null ? "" : Math.abs(due).toFixed(3)}
                className={cn(readOnlyClass, "font-semibold placeholder:font-normal", due !== null && dueTone(due))}
              />
            </Field>
            <NumField form={form} name="wastage" label="Wastage" decimals={3} />
            <NumField form={form} name="makingCharges" label="Making Charges" placeholder="0" />
            <p className={cn("col-span-full -mt-2 text-sm font-medium", due === null ? "text-muted-foreground" : dueTone(due))}>
              Previous due: {dueHint}
            </p>

            <FormField control={form.control} name="expectedDelivery" render={({ field }) => (
              <Field label="Expected Delivery" className="col-span-2"
                hint="Set per item. Each item in this bill can have its own delivery date.">
                <input type="date" className={fieldClass} {...field} />
              </Field>
            )} />
            {/* General Remarks — editable on Receiving / Pending / Processing */}
            <FormField control={form.control} name="remarks" render={({ field }) => (
              <Field label="Remarks" className="col-span-2">
                <textarea
                  placeholder="Notes..."
                  value={field.value ?? ""}
                  onChange={(e) => field.onChange(e.target.value)}
                  rows={3}
                  className={cn(fieldClass, "h-auto min-h-[84px] resize-y")}
                />
              </Field>
            )} />
          </div>

          {/* draft items list (only in new-order mode) */}
          {!selectedOrderId && draftItems.length > 0 && (
            <div className="mt-5 rounded-md bg-muted px-4 py-3">
              <p className="mb-1 font-semibold">Items in this order ({draftItems.length})</p>
              <table className="w-full text-[15px] tabular-nums">
                <thead>
                  <tr className="text-left text-sm text-muted-foreground [&>th]:py-1 [&>th]:pr-3 [&>th]:font-medium">
                    <th>#</th>
                    <th>Model</th>
                    <th className="text-right">Weight</th>
                    <th className="hidden text-right @md:table-cell">Fineness</th>
                    <th className="text-right">Final Wt</th>
                    <th><span className="sr-only">Remove</span></th>
                  </tr>
                </thead>
                <tbody>
                  {draftItems.map((d, i) => (
                    <tr
                      key={d.id}
                      onClick={() => handleEditDraftItem(d)}
                      title="Click to edit this item"
                      className="cursor-pointer border-t hover:bg-accent [&>td]:py-1 [&>td]:pr-3"
                    >
                      <td>{i + 1}</td>
                      <td>
                        <button type="button" className="inline-flex items-center gap-1.5 rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
                          {d.modelName}{d.phoneOrder ? " (Phone)" : ""}
                          <Pencil aria-hidden className="h-3.5 w-3.5 text-muted-foreground" />
                        </button>
                      </td>
                      <td className="text-right font-semibold text-gold">{formatMeasuredWeight(d.weight)}</td>
                      <td className="hidden text-right @md:table-cell">{d.fineness.toFixed(3)}</td>
                      <td className="text-right">{d.finalWeight.toFixed(3)}</td>
                      <td className="text-right">
                        <Button
                          type="button" variant="ghost" size="icon" title="Remove item" aria-label={`Remove item ${i + 1}`}
                          className="text-muted-foreground hover:text-destructive"
                          onClick={(e) => { e.stopPropagation(); handleRemoveDraft(d.id); }}
                        >
                          <X />
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Form>

        {/* Form buttons */}
        <div className="mt-6 flex flex-wrap gap-3">
          {selectedOrderId ? (
            <>
              <Button type="button" className="flex-1" onClick={onSave} disabled={updateMutation.isPending}>
                {updateMutation.isPending ? <Loader2 className="animate-spin" /> : <Save />} Save
              </Button>
              <Button type="button" variant="outline" onClick={resetForm}><X /> Cancel</Button>
            </>
          ) : (
            <>
              <Button
                type="button" className="min-w-full flex-1 @lg:min-w-0"
                variant={editingDraftItemId ? "outline" : "default"}
                disabled={draftItems.length === 0 || bulkMutation.isPending || billBlocked}
                onClick={handleBulkSubmit}
              >
                {bulkMutation.isPending ? <Loader2 className="animate-spin" /> : <CheckCircle />}
                Submit to Pending{draftItems.length > 0 ? ` (${draftItems.length})` : ""}
              </Button>
              <Button
                type="button" className="flex-1 @lg:flex-none"
                variant={editingDraftItemId ? "default" : "outline"}
                onClick={handleAddItem} disabled={billBlocked}
              >
                {editingDraftItemId ? <Check /> : <Plus />} {editingDraftItemId ? "Update item" : "Add item"}
              </Button>
              {/* Discard the changes without adding the item again */}
              {editingDraftItemId && (
                <Button type="button" variant="ghost" onClick={handleCancelEditDraftItem}>Cancel edit</Button>
              )}
              <Button type="button" variant="outline" onClick={() => setClearAllOpen(true)}><RotateCcw /> Clear all</Button>
            </>
          )}
          <Button type="button" variant="outline" onClick={() => setTimeout(() => window.print(), 100)}>
            <Printer /> Print
          </Button>
        </div>
      </section>

      {/* ═══ RIGHT: LIST ═══ */}
      <section aria-label="Receiving orders" className="min-w-0 xl:sticky xl:top-0">
        <PanelHeading title="Receiving orders" count={filteredOrders.length}>
          <SearchBox value={searchTerm} onChange={setSearchTerm} />
        </PanelHeading>
        <ListState loading={ordersLoading} empty={filteredOrders.length === 0} title="No orders found" hint="New orders will appear here">
          <RowsTable compact cardsBelow={490}>
            <thead>
              <tr>
                <th>Bill No</th>
                <th>Customer</th>
                <th>Date</th>
                <th>Model</th>
                <th className="num">Weight, touch</th>
                <th><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => {
                const isFirstOfToken = !seenTokens.has(order.tokenNo);
                seenTokens.add(order.tokenNo);
                return (
                  <ReceivingRow
                    key={order.id}
                    order={order}
                    isSelected={selectedOrderId === order.id}
                    count={tokenCounts[order.tokenNo] ?? 1}
                    isFirstOfToken={isFirstOfToken}
                    canDelete={order.status === "receiving"}
                    onSelect={() => handleRowClick(order)}
                    onDelete={() => setDeleteTarget(order)}
                  />
                );
              })}
            </tbody>
          </RowsTable>
        </ListState>
      </section>

      {/* ─── Create new customer dialog ─── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Customer</DialogTitle>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Customer ID" className="sm:col-span-2">
              <input readOnly className={readOnlyClass} value="Auto — assigned on save" />
            </Field>
            <Field label="Full Name *" className="sm:col-span-2">
              <input className={fieldClass} value={newCustomer.name}
                onChange={(e) => setNewCustomer((p) => ({ ...p, name: e.target.value }))} />
            </Field>
            <Field label="Phone Number" hint="Optional, but needed for WhatsApp notifications">
              <input className={fieldClass} inputMode="tel" value={newCustomer.phone}
                onChange={(e) => setNewCustomer((p) => ({ ...p, phone: e.target.value }))} />
            </Field>
            <Field label="Area / City *">
              <input className={fieldClass} value={newCustomer.city}
                onChange={(e) => setNewCustomer((p) => ({ ...p, city: e.target.value }))} />
            </Field>
            <Field label="Address" className="sm:col-span-2">
              <input className={fieldClass} value={newCustomer.address}
                onChange={(e) => setNewCustomer((p) => ({ ...p, address: e.target.value }))} />
            </Field>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button type="button" onClick={handleSaveNewCustomer} disabled={createCustomerMutation.isPending}>
              {createCustomerMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Save Customer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Create new model dialog ─── */}
      <Dialog open={createModelOpen} onOpenChange={setCreateModelOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Model</DialogTitle>
          </DialogHeader>
          <Field label="Model Name *">
            <input
              className={fieldClass}
              value={newModelName}
              autoFocus
              onChange={(e) => setNewModelName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); handleSaveNewModel(); } }}
              placeholder="e.g. Ring"
            />
          </Field>
          <DialogFooter className="gap-2">
            <Button type="button" variant="outline" onClick={() => setCreateModelOpen(false)}>Cancel</Button>
            <Button type="button" onClick={handleSaveNewModel} disabled={createModelMutation.isPending}>
              {createModelMutation.isPending ? <Loader2 className="animate-spin" /> : <Plus />} Save Model
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── Delete confirmation dialog ─── */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Order</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>Are you sure you want to delete <strong>Token #{deleteTarget.tokenNo}</strong> for <strong>{deleteTarget.customer.name}</strong>? This cannot be undone.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
              className={buttonVariants({ variant: "destructive" })}
            >
              {deleteMutation.isPending && <Loader2 className="animate-spin" />} Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ─── Clear-all confirmation dialog ─── */}
      <AlertDialog open={clearAllOpen} onOpenChange={setClearAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear all items?</AlertDialogTitle>
            <AlertDialogDescription>
              Clear all items and start over? This removes the {draftItems.length} queued item
              {draftItems.length === 1 ? "" : "s"} and resets the customer, token and bill.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleClearAll(); }}
              className={buttonVariants({ variant: "destructive" })}
            >
              Clear All
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* FIX 1: print the FULL bill (OrderBill) for every item under this token/bill */}
      <PrintArea>
        {/* After loading only: the bill shows the time, which can differ between server and browser */}
        {isMounted && (() => {
          const v = form.getValues();
          const cust = selectedCustomer
            ? { name: selectedCustomer.name, phone: selectedCustomer.phone, city: selectedCustomer.city, customerCode: selectedCustomer.customerCode, totalDue: selectedCustomer.totalDue }
            : null;
          const source = draftItems.length > 0 ? draftItems : [{
            id: "current",
            modelId: v.modelId ?? "",
            modelName: modelsData.find((m) => m.id === v.modelId)?.name ?? "—",
            weight: v.weight, fineness: v.fineness,
            touchValue: v.touchValue, touchType: v.touchType, customPurity: v.customPurity,
            length: v.length, lengthUnit: v.lengthUnit, clip: v.clip ?? "", seal: v.seal ?? "",
            finalWeight: v.finalWeight, wastage: v.wastage, makingCharges: v.makingCharges, phoneOrder: v.phoneOrder,
            remarks: v.remarks ?? "", expectedDelivery: v.expectedDelivery ?? "",
          } as DraftItem];
          const bills: BillOrder[] = source.map((d) => ({
            tokenNo: v.tokenNo, billNo: v.billNo, recDate: now.toISOString(), status: "receiving",
            phoneOrder: d.phoneOrder, fineness: d.fineness, touchType: d.touchType, touchValue: d.touchValue, customPurity: d.customPurity,
            weight: d.weight, length: d.length, lengthUnit: d.lengthUnit, clip: d.clip, seal: d.seal,
            finalWeight: d.finalWeight, wastage: d.wastage, makingCharges: d.makingCharges,
            expectedDelivery: d.expectedDelivery || null, remarks: d.remarks || null,
            model: { name: d.modelName }, employee: null, customer: cust,
          }));
          return <OrderBill items={bills} />;
        })()}
      </PrintArea>
    </div>
  );
}
