"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Plus, Save, X, RotateCcw, Printer, Search, Package, Trash2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Combobox } from "@/components/ui/combobox";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Form, FormControl, FormField, FormItem } from "@/components/ui/form";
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

/* ─── Types ─────────────────────────────────────────────────────── */
interface Customer { id: string; name: string; phone: string; city: string | null; totalDue: number; }
interface GoldModel { id: string; code: string; name: string; }
interface Order {
  id: string; tokenNo: number; billNo: string; recDate: string;
  contactNo: string; customerId: string; modelId: string | null;
  weight: number; fineness: number; fullTouch: number; halfTouch: number;
  touchMode: string | null;
  length: number; lengthUnit: string; clip: string | null; phoneOrder: boolean;
  seal: string | null; finalWeight: number; balance: number; wastage: number;
  makingCharges: number; expectedDelivery: string | null; remarks: string | null;
  status: string;
  customer: Customer; model: GoldModel | null;
}

function generateBillNo() {
  return Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(6, "X");
}

/* FIX 3: "C" + last 4 digits of timestamp + 2 random alphanumerics, e.g. "C8472KX" */
function generateCustomerId() {
  return (
    "C" +
    Date.now().toString().slice(-4) +
    Math.random().toString(36).substring(2, 4).toUpperCase()
  );
}

const ID_PROOF_TYPES = ["Aadhaar", "PAN", "Passport", "Other"] as const;
interface NewCustomerForm {
  customerId: string;
  name: string;
  phone: string;
  city: string;
  address: string;
  idProofType: string;
  idProofNumber: string;
}

/* ─── Zod schema ─────────────────────────────────────────────────── */
const schema = z.object({
  tokenNo: z.number(),
  billNo: z.string(),
  contactNo: z.string().min(1, "Contact required"),
  customerId: z.string().min(1, "Customer required"),
  modelId: z.string().optional(),
  weight: z.number().min(0),
  fineness: z.number().min(0),
  fullTouch: z.number().min(0),
  halfTouch: z.number().min(0),
  touchMode: z.enum(["half", "full", ""]),
  length: z.number().min(0),
  lengthUnit: z.enum(["INCH", "PIDI", "SIZE"]),
  clip: z.string().optional(),
  phoneOrder: z.boolean(),
  seal: z.string().optional(),
  finalWeight: z.number().min(0),
  balance: z.number().min(0),
  wastage: z.number().min(0),
  makingCharges: z.number().min(0),
  expectedDelivery: z.string().optional(),
  remarks: z.string().optional(),
});
type FormValues = z.infer<typeof schema>;

/* ─── Style helpers (LIGHT THEME) ────────────────────────────────── */
const lbl: React.CSSProperties = {
  display: "block", fontSize: "12px", fontWeight: 500,
  color: "var(--ord-label)", marginBottom: "4px",
};
const inp: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px solid var(--ord-border)", background: "var(--ord-input-bg)",
  padding: "0 12px", fontSize: "13px", color: "var(--ord-text)",
  outline: "none", transition: "all 0.15s",
};
const inpRo: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px dashed var(--ord-ro-border)", background: "var(--ord-ro-bg)",
  padding: "0 12px", fontSize: "13px", color: "var(--ord-ro-text)",
  cursor: "default", outline: "none",
};
const inpCalc: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px solid var(--ord-calc-border)", background: "var(--ord-calc-bg)",
  padding: "0 12px", fontSize: "13px", fontWeight: 600,
  color: "var(--ord-calc-text)", cursor: "default", outline: "none",
};
/* Auto-calculated Weight field (read-only, blue) */
const inpWeight: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px solid #bfdbfe", background: "#f0f7ff",
  padding: "0 12px", fontSize: "13px", fontWeight: 600,
  color: "#1d4ed8", cursor: "default", outline: "none",
};
/* Disabled touch field */
const inpDisabled: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px dashed #e2e8f0", background: "#f9fafb",
  padding: "0 12px", fontSize: "13px", color: "#94a3b8",
  cursor: "not-allowed", opacity: 0.6, outline: "none",
};

function inputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#2d6a9f";
  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(45,106,159,0.12)";
}
function inputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "var(--ord-border)";
  e.currentTarget.style.boxShadow = "none";
}

/* ─── Section header ─────────────────────────────────────────────── */
function Section({ label, first = false }: { label: string; first?: boolean }) {
  return (
    <div style={{
      marginTop: first ? 0 : "16px",
      marginBottom: "8px",
      borderTop: first ? "none" : "1px solid var(--ord-divider)",
      paddingTop: first ? 0 : "14px",
    }}>
      <p style={{
        fontSize: "10px", fontWeight: 700, color: "var(--ord-section)",
        letterSpacing: "0.12em", textTransform: "uppercase", margin: 0,
      }}>{label}</p>
    </div>
  );
}

/* ─── Number field ───────────────────────────────────────────────── */
function NumField({
  form, name, label, readOnly = false, calc = false, placeholder = "0.000",
}: {
  form: ReturnType<typeof useForm<FormValues>>;
  name: keyof FormValues;
  label: string;
  readOnly?: boolean;
  calc?: boolean;
  placeholder?: string;
}) {
  return (
    <FormField
      control={form.control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <label style={lbl}>{label}</label>
          <FormControl>
            {readOnly || calc ? (
              <input
                type="text"
                readOnly
                placeholder={placeholder}
                style={calc ? inpCalc : inpRo}
                value={(field.value as number) ? String(field.value) : ""}
              />
            ) : (
              <DecimalInput
                style={inp}
                placeholder={placeholder}
                value={field.value as number}
                onFocus={inputFocus}
                onBlur={inputBlur}
                onChange={(n) => field.onChange(n)}
              />
            )}
          </FormControl>
        </FormItem>
      )}
    />
  );
}

/* ── Mini status badge in table ── */
function StatusPill({ status }: { status: string }) {
  const map: Record<string, { bg: string; color: string; label: string }> = {
    receiving:  { bg: "#dbeafe", color: "#1e40af", label: "Re" },
    pending:    { bg: "#fef3c7", color: "#92400e", label: "Pe" },
    processing: { bg: "#ede9fe", color: "#5b21b6", label: "Pr" },
    completed:  { bg: "#dcfce7", color: "#14532d", label: "Cm" },
    delivered:  { bg: "#f1f5f9", color: "var(--ord-text-secondary)", label: "Dl" },
    rework:     { bg: "#fee2e2", color: "#991b1b", label: "Rw" },
  };
  const s = map[status] ?? map.pending;
  return (
    <span className="badge-pop" style={{
      background: s.bg, color: s.color, fontSize: "10px", fontWeight: 700,
      padding: "2px 7px", borderRadius: "20px", display: "inline-block",
    }}>{s.label}</span>
  );
}

/* ══════════════════════════════════════════════════════════════════ */
export function ReceivingTab() {
  const qc = useQueryClient();
  const [now, setNow] = useState(new Date());
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  /* FIX 3: create-customer modal */
  const [createOpen, setCreateOpen] = useState(false);
  const [newCustomer, setNewCustomer] = useState<NewCustomerForm>({
    customerId: "", name: "", phone: "", city: "", address: "",
    idProofType: "Aadhaar", idProofNumber: "",
  });

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(t);
  }, []);

  /* ── Queries ── */
  const { data: nextTokenData, refetch: refetchNextToken } = useQuery({
    queryKey: ["next-token"],
    queryFn: async () => {
      const res = await fetch("/api/orders/next-token");
      if (!res.ok) throw new Error("Failed");
      return (await res.json()) as { nextToken: number };
    },
    staleTime: 0,
  });

  const { data: customersData = [] } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await fetch("/api/customers?pageSize=500");
      const j = await res.json();
      return (j.data ?? []) as Customer[];
    },
  });

  const { data: modelsData = [] } = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const res = await fetch("/api/models");
      const j = await res.json();
      return (j.data ?? []) as GoldModel[];
    },
  });

  const { data: ordersData = [], isLoading: ordersLoading } = useQuery({
    queryKey: ["orders", "receiving-table"],
    queryFn: async () => {
      const [r1, r2] = await Promise.all([
        fetch("/api/orders?status=receiving").then(r => r.json()),
        fetch("/api/orders?status=pending").then(r => r.json()),
      ]);
      const combined = [...(r1.data ?? []), ...(r2.data ?? [])] as Order[];
      return combined.sort((a, b) => b.tokenNo - a.tokenNo);
    },
  });

  const form = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      tokenNo: 1, billNo: "", contactNo: "", customerId: "",
      modelId: "", weight: 0, fineness: 0, fullTouch: 0, halfTouch: 0, touchMode: "",
      length: 0, lengthUnit: "INCH", clip: "", phoneOrder: false, seal: "",
      finalWeight: 0, balance: 0, wastage: 0, makingCharges: 0,
      expectedDelivery: "", remarks: "",
    },
  });

  const weight = useWatch({ control: form.control, name: "weight" });
  const fineness = useWatch({ control: form.control, name: "fineness" });
  const halfTouch = useWatch({ control: form.control, name: "halfTouch" });
  const fullTouch = useWatch({ control: form.control, name: "fullTouch" });
  const touchMode = useWatch({ control: form.control, name: "touchMode" });
  const phoneOrder = useWatch({ control: form.control, name: "phoneOrder" });

  /* FIX 3: generate the bill number ONLY on the client (after mount) so the
     server-rendered HTML and first client render match (no hydration mismatch). */
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
    if (!selectedOrderId) form.setValue("billNo", generateBillNo());
    // mount-only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Auto-calculate WEIGHT from fineness + the chosen touch value.
     Weight = (halfTouch * 99.5) / fineness  OR  (fullTouch * 99.9) / fineness */
  useEffect(() => {
    if (!fineness || fineness <= 0) { form.setValue("weight", 0); return; }
    if (touchMode === "half" && halfTouch > 0) {
      form.setValue("weight", parseFloat(((halfTouch * 99.5) / fineness).toFixed(3)));
    } else if (touchMode === "full" && fullTouch > 0) {
      form.setValue("weight", parseFloat(((fullTouch * 99.9) / fineness).toFixed(3)));
    } else {
      form.setValue("weight", 0);
    }
  }, [fineness, halfTouch, fullTouch, touchMode, form]);

  /* Touch handlers: typing one touch picks the mode and clears the other. */
  const handleHalfTouchChange = (n: number) => {
    form.setValue("halfTouch", n);
    if (n > 0) { form.setValue("touchMode", "half"); form.setValue("fullTouch", 0); }
    else { form.setValue("touchMode", ""); }
  };
  const handleFullTouchChange = (n: number) => {
    form.setValue("fullTouch", n);
    if (n > 0) { form.setValue("touchMode", "full"); form.setValue("halfTouch", 0); }
    else { form.setValue("touchMode", ""); }
  };

  /* FIX 4: phone orders zero out (and lock) final weight, balance, wastage & charges */
  useEffect(() => {
    if (phoneOrder) {
      form.setValue("finalWeight", 0);
      form.setValue("balance", 0);
      form.setValue("wastage", 0);
      form.setValue("makingCharges", 0);
    }
  }, [phoneOrder, form]);

  useEffect(() => {
    if (nextTokenData && !selectedOrderId) form.setValue("tokenNo", nextTokenData.nextToken);
  }, [nextTokenData, selectedOrderId, form]);

  /* ─── FIX 1: resetForm() — fully resets including fresh bill ─── */
  const resetForm = useCallback(async () => {
    setSelectedOrderId(null);
    const { data: fresh } = await refetchNextToken();
    form.reset({
      tokenNo: fresh?.nextToken ?? nextTokenData?.nextToken ?? 1,
      billNo: generateBillNo(),
      contactNo: "", customerId: "", modelId: "", weight: 0, fineness: 0,
      fullTouch: 0, halfTouch: 0, touchMode: "", length: 0, lengthUnit: "INCH", clip: "",
      phoneOrder: false, seal: "", finalWeight: 0, balance: 0, wastage: 0,
      makingCharges: 0, expectedDelivery: "", remarks: "",
    });
  }, [form, nextTokenData?.nextToken, refetchNextToken]);

  const fillCustomer = useCallback((c: Customer) => {
    form.setValue("customerId", c.id);
    form.setValue("contactNo", c.phone);
  }, [form]);

  /* FIX 3: open the create-customer modal pre-filled with the typed name */
  const openCreateCustomer = useCallback((searchText: string) => {
    setNewCustomer({
      customerId: generateCustomerId(),
      name: searchText, phone: "", city: "", address: "",
      idProofType: "Aadhaar", idProofNumber: "",
    });
    setCreateOpen(true);
  }, []);

  const createCustomerMutation = useMutation({
    mutationFn: async (payload: NewCustomerForm) => {
      const res = await fetch("/api/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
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
      toast.success("Customer created and selected");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const handleSaveNewCustomer = () => {
    if (!newCustomer.name.trim() || !newCustomer.phone.trim() || !newCustomer.city.trim()) {
      toast.error("Name, phone and area are required");
      return;
    }
    createCustomerMutation.mutate(newCustomer);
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

  const tokenDisplay = String(form.watch("tokenNo")).padStart(3, "0");
  const billDisplay = form.watch("billNo");

  /* ── Mutations ── */
  const createMutation = useMutation({
    mutationFn: async (data: FormValues) => {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...data, status: "pending" }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to save");
    },
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["next-token"] });
      toast.success("Order saved — appears in Pending tab");
      await resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<FormValues> }) => {
      const res = await fetch(`/api/orders/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to update");
    },
    onSuccess: async () => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order updated");
      await resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* ─── FIX 2: DELETE mutation ─── */
  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/orders/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error ?? "Delete failed");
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
    const mode: "half" | "full" | "" =
      order.touchMode === "half" || order.touchMode === "full"
        ? order.touchMode
        : order.halfTouch > 0 ? "half" : order.fullTouch > 0 ? "full" : "";
    form.reset({
      tokenNo: order.tokenNo, billNo: order.billNo, contactNo: order.contactNo,
      customerId: order.customerId, modelId: order.modelId ?? "",
      weight: order.weight, fineness: order.fineness, fullTouch: order.fullTouch,
      halfTouch: order.halfTouch, touchMode: mode, length: order.length,
      lengthUnit: order.lengthUnit as "INCH" | "PIDI" | "SIZE",
      clip: order.clip ?? "", phoneOrder: order.phoneOrder, seal: order.seal ?? "",
      finalWeight: order.finalWeight, balance: order.balance, wastage: order.wastage,
      makingCharges: order.makingCharges,
      expectedDelivery: order.expectedDelivery ? order.expectedDelivery.split("T")[0] : "",
      remarks: order.remarks ?? "",
    });
  };

  const validateWeight = (v: FormValues): boolean => {
    if (!v.fineness || v.fineness <= 0) { toast.error("Fineness is required"); return false; }
    if ((v.halfTouch <= 0) && (v.fullTouch <= 0)) { toast.error("Enter Half Touch or Full Touch"); return false; }
    if (!v.weight || v.weight <= 0) { toast.error("Cannot calculate weight - check fineness and touch values"); return false; }
    return true;
  };

  const onAdd = form.handleSubmit((v) => { if (!selectedOrderId && validateWeight(v)) createMutation.mutate(v); });
  const onSave = form.handleSubmit((v) => { if (selectedOrderId && validateWeight(v)) updateMutation.mutate({ id: selectedOrderId, data: v }); });

  const filteredOrders = ordersData.filter(o =>
    o.customer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  /* ════════════════════════════════════════════════════════════════ */
  return (
    <div style={{
      display: "grid", gridTemplateColumns: "45% 55%", gap: "20px",
      padding: "20px", height: "calc(100vh - 180px)", background: "var(--ord-bg)",
    }}>

      {/* ═══ LEFT: FORM CARD ═══ */}
      <div className="anim-slide-left card-hover" style={{
        background: "var(--ord-card)", borderRadius: "10px",
        border: "1px solid var(--ord-border)",
        overflow: "hidden", display: "flex", flexDirection: "column",
      }}>

        {/* Form header */}
        <div style={{
          background: "var(--ord-formhead-bg)", borderBottom: "1px solid var(--ord-border)",
          padding: "14px 20px", display: "flex",
          justifyContent: "space-between", alignItems: "center", flexShrink: 0,
        }}>
          <span style={{
            color: "#2d6a9f", fontSize: "13px", fontWeight: 700,
            letterSpacing: "0.08em",
          }}>
            {selectedOrderId ? "EDIT ORDER" : "NEW ORDER"}
          </span>
          <div style={{ display: "flex", gap: "8px" }}>
            <span
              key={`token-${tokenDisplay}`}
              className="anim-pulse-once"
              style={{
                background: "#c8960c", color: "white",
                padding: "4px 12px", borderRadius: "6px",
                fontSize: "12px", fontWeight: 700, letterSpacing: "0.04em",
                transition: "opacity 0.2s ease",
              }}>
              TOKEN: {tokenDisplay}
            </span>
            <span
              key="bill-display"
              style={{
                background: "#2d6a9f", color: "white",
                padding: "4px 12px", borderRadius: "6px",
                fontSize: "12px", fontWeight: 600, letterSpacing: "0.04em",
                transition: "opacity 0.2s ease",
              }}>
              BILL: {isMounted && billDisplay ? billDisplay : "------"}
            </span>
          </div>
        </div>

        {/* Form body */}
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 20px" }}>
          <Form {...form}>

            <Section label="Customer Details" first />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={lbl}>Rec. Date</label>
                <input readOnly style={{ ...inpRo, fontFamily: "ui-monospace, monospace" }}
                  value={format(now, "dd MMM yyyy HH:mm:ss")} />
              </div>

              <div>
                <label style={lbl}>Contact No *</label>
                <FormField control={form.control} name="contactNo" render={({ field }) => (
                  <FormControl>
                    <input {...field}
                      onChange={(e) => { field.onChange(e.target.value); handleContactChange(e.target.value); }}
                      onFocus={inputFocus} onBlur={inputBlur}
                      style={inp} placeholder="Phone number" />
                  </FormControl>
                )} />
              </div>

              <div>
                <label style={lbl}>Customer ID</label>
                <input readOnly style={inpRo} value={selectedCustomer?.id?.slice(-8) ?? ""} placeholder="Auto-filled" />
              </div>

              <div style={{ gridColumn: "1 / -1" }}>
                <label style={lbl}>Name *</label>
                <FormField control={form.control} name="customerId" render={({ field }) => (
                  <FormControl>
                    <Combobox
                      options={customersData.map((c: Customer) => ({ value: c.id, label: `${c.name}${c.city ? ` — ${c.city}` : ""}` }))}
                      value={field.value}
                      onValueChange={(id) => { field.onChange(id); handleCustomerSelect(id); }}
                      placeholder="Search customer..."
                      searchPlaceholder="Type name or area..."
                      onCreateNew={openCreateCustomer}
                    />
                  </FormControl>
                )} />
              </div>

              <div style={{ gridColumn: "1 / -1" }}>
                <label style={lbl}>Area</label>
                <input readOnly style={inpRo} value={selectedCustomer?.city ?? ""} placeholder="Auto-filled" />
              </div>
            </div>

            <Section label="Item Details" />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={lbl}>Model</label>
                <FormField control={form.control} name="modelId" render={({ field }) => (
                  <FormControl>
                    <Combobox
                      options={modelsData.map((m: GoldModel) => ({ value: m.id, label: `${m.code} — ${m.name}` }))}
                      value={field.value ?? ""}
                      onValueChange={field.onChange}
                      placeholder="Select model..."
                      searchPlaceholder="Search model..."
                    />
                  </FormControl>
                )} />
              </div>
              <div style={{ gridColumn: "1 / -1" }}>
                <NumField form={form} name="fineness" label="Fineness *" placeholder="e.g. 92.000" />
              </div>

              <div style={{ gridColumn: "1 / -1", marginTop: "-4px" }}>
                <p style={{ color: "#94a3b8", fontSize: "11px", fontStyle: "italic", margin: 0 }}>
                  Enter either Half Touch or Full Touch — not both
                </p>
              </div>

              {/* Half Touch — drives Weight; disables Full Touch when used */}
              <FormField control={form.control} name="halfTouch" render={({ field }) => (
                <FormItem>
                  <label style={lbl}>Half Touch</label>
                  <FormControl>
                    <DecimalInput
                      placeholder={touchMode === "full" ? "Disabled - clear other field first" : "0.000"}
                      disabled={touchMode === "full"}
                      style={touchMode === "full" ? inpDisabled : inp}
                      value={field.value as number}
                      onFocus={touchMode === "full" ? undefined : inputFocus}
                      onBlur={touchMode === "full" ? undefined : inputBlur}
                      onChange={handleHalfTouchChange}
                    />
                  </FormControl>
                </FormItem>
              )} />

              {/* Full Touch — drives Weight; disables Half Touch when used */}
              <FormField control={form.control} name="fullTouch" render={({ field }) => (
                <FormItem>
                  <label style={lbl}>Full Touch</label>
                  <FormControl>
                    <DecimalInput
                      placeholder={touchMode === "half" ? "Disabled - clear other field first" : "0.000"}
                      disabled={touchMode === "half"}
                      style={touchMode === "half" ? inpDisabled : inp}
                      value={field.value as number}
                      onFocus={touchMode === "half" ? undefined : inputFocus}
                      onBlur={touchMode === "half" ? undefined : inputBlur}
                      onChange={handleFullTouchChange}
                    />
                  </FormControl>
                </FormItem>
              )} />

              {/* Weight — READ ONLY, auto-calculated */}
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={lbl}>Weight (g)</label>
                <input
                  readOnly
                  placeholder="Auto-calculated"
                  style={inpWeight}
                  value={weight ? weight.toFixed(3) : ""}
                />
                <p style={{ fontSize: "11px", color: "#6b7280", margin: "4px 0 0 0" }}>
                  Auto-calculated from touch values
                </p>
              </div>
            </div>

            <Section label="Measurements" />
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
              <div>
                <label style={lbl}>Length</label>
                <FormField control={form.control} name="length" render={({ field }) => (
                  <FormControl>
                    <DecimalInput style={inp} placeholder="0.000"
                      onFocus={inputFocus} onBlur={inputBlur}
                      value={field.value as number}
                      onChange={(n) => field.onChange(n)} />
                  </FormControl>
                )} />
              </div>
              <div>
                <label style={lbl}>Unit</label>
                <FormField control={form.control} name="lengthUnit" render={({ field }) => (
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="h-9 text-[13px] border-[#e2e8f0] focus:ring-2 focus:ring-[#1e3a5f]/10 focus:border-[#1e3a5f]">
                        <SelectValue />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="INCH">INCH</SelectItem>
                      <SelectItem value="PIDI">PIDI</SelectItem>
                      <SelectItem value="SIZE">SIZE</SelectItem>
                    </SelectContent>
                  </Select>
                )} />
              </div>
              <div>
                <label style={lbl}>Clip</label>
                <FormField control={form.control} name="clip" render={({ field }) => (
                  <FormControl><input style={inp} {...field} onFocus={inputFocus} onBlur={inputBlur} /></FormControl>
                )} />
              </div>
              <div>
                <label style={lbl}>Seal</label>
                <FormField control={form.control} name="seal" render={({ field }) => (
                  <FormControl><input style={inp} placeholder="e.g. 916 TR" {...field} onFocus={inputFocus} onBlur={inputBlur} /></FormControl>
                )} />
              </div>
              <NumField form={form} name="finalWeight" label="Final Weight" readOnly={phoneOrder} />

              {/* FIX 1: Balance shows the selected customer's current due (read-only, in grams) */}
              {(() => {
                const due = selectedCustomer ? selectedCustomer.totalDue : null;
                const dueColor =
                  due === null ? "#94a3b8" : due > 0 ? "#dc2626" : due < 0 ? "#2563aa" : "#16a34a";
                const dueLabel =
                  due === null
                    ? "Select customer first"
                    : due > 0
                    ? "↑ Customer owes shop"
                    : due < 0
                    ? "↓ Shop owes customer"
                    : "✓ No due";
                const dueValue = due === null ? "" : Math.abs(due).toFixed(3);
                return (
                  <div>
                    <label style={lbl}>Balance</label>
                    <input
                      readOnly
                      placeholder="0.000"
                      value={dueValue}
                      style={{
                        height: "36px", width: "100%", borderRadius: "6px",
                        border: "1px solid #e2e8f0", background: "#ffffff",
                        padding: "0 12px", fontSize: "13px", fontWeight: 600,
                        color: dueColor, cursor: "default", outline: "none",
                      }}
                    />
                    <p style={{ fontSize: "11px", margin: "4px 0 0 0", color: dueColor, fontWeight: 500 }}>
                      {dueLabel}
                    </p>
                  </div>
                );
              })()}

              <NumField form={form} name="wastage" label="Wastage" readOnly={phoneOrder} />
              <NumField form={form} name="makingCharges" label="Making Charges" placeholder="0" readOnly={phoneOrder} />

              <div style={{ gridColumn: "1 / -1" }}>
                <FormField control={form.control} name="phoneOrder" render={({ field }) => (
                  <FormItem>
                    <div style={{
                      display: "flex", alignItems: "center", gap: "10px",
                      padding: "8px 12px", background: "var(--ord-bg)",
                      borderRadius: "6px", border: "1px solid var(--ord-border)",
                    }}>
                      <FormControl>
                        <Checkbox checked={field.value} onCheckedChange={field.onChange} />
                      </FormControl>
                      <label style={{ ...lbl, margin: 0, cursor: "pointer" }}>Phone Order</label>
                    </div>
                    {/* FIX 4: info text while phone order is active */}
                    {phoneOrder && (
                      <p style={{
                        color: "#6b7280", fontSize: "11px", fontStyle: "italic",
                        margin: "4px 0 0 2px",
                      }}>
                        Final weight, balance, wastage &amp; charges set to 0
                      </p>
                    )}
                  </FormItem>
                )} />
              </div>
            </div>

            <Section label="Delivery" />
            <div style={{ display: "grid", gridTemplateColumns: "1fr", gap: "12px" }}>
              <div>
                <label style={lbl}>Expected Delivery</label>
                <FormField control={form.control} name="expectedDelivery" render={({ field }) => (
                  <FormControl><input type="date" style={inp} {...field} onFocus={inputFocus} onBlur={inputBlur} /></FormControl>
                )} />
              </div>
              <div>
                <label style={lbl}>Remarks</label>
                <FormField control={form.control} name="remarks" render={({ field }) => (
                  <FormControl><input style={inp} placeholder="Notes..." {...field} onFocus={inputFocus} onBlur={inputBlur} /></FormControl>
                )} />
              </div>
            </div>
          </Form>
        </div>

        {/* Form footer */}
        <div style={{
          background: "var(--ord-bg)", borderTop: "1px solid var(--ord-border)",
          padding: "12px 20px", display: "flex", gap: "8px", flexShrink: 0,
        }}>
          {!selectedOrderId ? (
            <button onClick={onAdd} disabled={createMutation.isPending}
              className="btn-lift"
              style={{
                background: "#2d6a9f", color: "white", border: "none",
                height: "36px", padding: "0 18px", borderRadius: "6px",
                fontSize: "13px", fontWeight: 600, cursor: "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
              onMouseOver={(e) => (e.currentTarget.style.background = "#1e4f7a")}
              onMouseOut={(e) => (e.currentTarget.style.background = "#2d6a9f")}
            >
              {createMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              ADD
            </button>
          ) : (
            <button onClick={onSave} disabled={updateMutation.isPending}
              className="btn-lift"
              style={{
                background: "#2d6a9f", color: "white", border: "none",
                height: "36px", padding: "0 18px", borderRadius: "6px",
                fontSize: "13px", fontWeight: 600, cursor: "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
              onMouseOver={(e) => (e.currentTarget.style.background = "#1e4f7a")}
              onMouseOut={(e) => (e.currentTarget.style.background = "#2d6a9f")}
            >
              {updateMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              SAVE
            </button>
          )}
          <button onClick={resetForm}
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
          {selectedOrderId && (
            <button onClick={resetForm}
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
              <X size={13} /> CANCEL
            </button>
          )}
          <button onClick={() => window.print()}
            className="btn-lift"
            style={{
              background: "var(--ord-card)", color: "#2d6a9f",
              border: "1px solid #2d6a9f", height: "36px", padding: "0 16px",
              borderRadius: "6px", fontSize: "13px", fontWeight: 500,
              cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
              marginLeft: "auto",
            }}
            onMouseOver={(e) => (e.currentTarget.style.background = "var(--ord-row-hover)")}
            onMouseOut={(e) => (e.currentTarget.style.background = "var(--ord-card)")}
          >
            <Printer size={13} /> PRINT
          </button>
        </div>
      </div>

      {/* ═══ RIGHT: TABLE CARD ═══ */}
      <div className="anim-slide-right card-hover" style={{
        background: "var(--ord-card)", borderRadius: "10px",
        border: "1px solid var(--ord-border)",
        overflow: "hidden", display: "flex", flexDirection: "column",
      }}>

        {/* Table header */}
        <div style={{
          background: "var(--ord-card)", borderBottom: "1px solid var(--ord-border)",
          padding: "14px 16px", display: "flex",
          justifyContent: "space-between", alignItems: "center", flexShrink: 0,
        }}>
          <span style={{
            color: "#2d6a9f", fontSize: "12px", fontWeight: 700,
            letterSpacing: "0.08em",
          }}>RECEIVING ORDERS</span>
          <span style={{
            background: "var(--ord-pill-bg)", color: "var(--ord-pill-text)",
            borderRadius: "20px", padding: "2px 10px",
            fontSize: "12px", fontWeight: 600,
            transition: "all 0.2s ease",
          }}>
            {filteredOrders.length}
          </span>
        </div>

        {/* Search */}
        <div style={{
          background: "var(--ord-bg)", borderBottom: "1px solid var(--ord-border)",
          padding: "10px 14px", flexShrink: 0,
        }}>
          <div style={{ position: "relative" }}>
            <Search size={14} style={{
              position: "absolute", left: "10px", top: "50%",
              transform: "translateY(-50%)", color: "#94a3b8",
            }} />
            <input
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by customer name..."
              style={{
                width: "100%", height: "32px", border: "1px solid var(--ord-border)",
                borderRadius: "6px", fontSize: "12px",
                padding: "0 10px 0 30px", background: "var(--ord-card)", outline: "none",
                color: "var(--ord-text)",
              }}
            />
          </div>
        </div>

        {/* Table */}
        <div style={{ flex: 1, overflowY: "auto", overflowX: "auto" }}>
          {ordersLoading ? (
            <div style={{ padding: "12px" }}>
              {Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="shimmer-bar" style={{
                  height: "42px", borderRadius: "4px", marginBottom: "4px",
                }} />
              ))}
            </div>
          ) : filteredOrders.length === 0 ? (
            <div style={{
              display: "flex", flexDirection: "column",
              alignItems: "center", justifyContent: "center",
              height: "200px", gap: "8px",
            }}>
              <Package size={40} style={{ color: "#cbd5e1" }} />
              <p style={{ color: "#94a3b8", fontSize: "14px", margin: 0 }}>No orders found</p>
              <p style={{ color: "#cbd5e1", fontSize: "12px", margin: 0 }}>
                New orders will appear here
              </p>
            </div>
          ) : (
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
              <thead style={{ position: "sticky", top: 0 }}>
                <tr style={{ background: "var(--ord-thead-bg)" }}>
                  {["Order No", "Date", "Time", "Customer", "Area", "Model", "Weight", "Fineness", "Touch", "St", ""].map((h, i, arr) => (
                    <th key={i} style={{
                      padding: "0 12px", height: "34px", textAlign: "left",
                      color: "var(--ord-thead-text)", fontSize: "11px", fontWeight: 700,
                      letterSpacing: "0.06em", textTransform: "uppercase",
                      whiteSpace: "nowrap", borderBottom: "1px solid var(--ord-thead-border)",
                      ...(i === arr.length - 1 ? { textAlign: "center" as const, width: "44px" } : {}),
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {filteredOrders.map((order, i) => {
                  const isSelected = selectedOrderId === order.id;
                  const canDelete = order.status === "receiving";
                  return (
                    <tr key={order.id}
                      onClick={() => handleRowClick(order)}
                      className="anim-row"
                      style={{
                        ["--row-index" as string]: i,
                        background: isSelected ? "var(--ord-row-sel)" : i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)",
                        borderBottom: "1px solid var(--ord-divider)",
                        cursor: "pointer",
                        borderLeft: isSelected ? "3px solid #c8960c" : "3px solid transparent",
                        transition: "background-color 0.12s ease, border-left-width 0.1s ease",
                      } as React.CSSProperties}
                      onMouseOver={(e) => { if (!isSelected) e.currentTarget.style.background = "var(--ord-row-hover)"; }}
                      onMouseOut={(e) => { if (!isSelected) e.currentTarget.style.background = i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)"; }}
                    >
                      <td style={{ padding: "0 12px", height: "42px", color: "#c8960c", fontWeight: 700 }}>{order.tokenNo}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>
                        {format(new Date(order.recDate), "dd/MM/yy")}
                      </td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>
                        {format(new Date(order.recDate), "HH:mm")}
                      </td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text)", fontWeight: 500 }}>{order.customer.name}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-muted)" }}>{order.customer.city ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.model?.name ?? "—"}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.weight.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)" }}>{order.fineness.toFixed(3)}</td>
                      <td style={{ padding: "0 12px", color: "var(--ord-text-secondary)", whiteSpace: "nowrap" }}>
                        {(order.touchMode === "half" || (order.touchMode !== "full" && order.halfTouch > 0))
                          ? `HT: ${order.halfTouch.toFixed(3)}`
                          : order.fullTouch > 0
                          ? `FT: ${order.fullTouch.toFixed(3)}`
                          : "—"}
                      </td>
                      <td style={{ padding: "0 12px" }}>
                        <StatusPill status={order.status} />
                      </td>
                      <td style={{ padding: "0 8px", textAlign: "center" }}>
                        {canDelete && (
                          <button
                            onClick={(e) => { e.stopPropagation(); setDeleteTarget(order); }}
                            title="Delete order"
                            style={{
                              width: "28px", height: "28px", borderRadius: "4px",
                              background: "transparent", color: "#94a3b8",
                              border: "none", cursor: "pointer",
                              display: "inline-flex", alignItems: "center", justifyContent: "center",
                              transition: "all 0.15s",
                            }}
                            onMouseOver={(e) => {
                              e.currentTarget.style.background = "#fee2e2";
                              e.currentTarget.style.color = "#dc2626";
                              e.currentTarget.style.transform = "scale(1.1)";
                            }}
                            onMouseOut={(e) => {
                              e.currentTarget.style.background = "transparent";
                              e.currentTarget.style.color = "#94a3b8";
                              e.currentTarget.style.transform = "scale(1)";
                            }}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ─── FIX 3: Create new customer dialog ─── */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="anim-scale">
          <DialogHeader>
            <DialogTitle>Add New Customer</DialogTitle>
          </DialogHeader>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "12px" }}>
            <div style={{ gridColumn: "1 / -1" }}>
              <label style={lbl}>Customer ID (auto)</label>
              <input readOnly style={inpRo} value={newCustomer.customerId} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label style={lbl}>Full Name *</label>
              <input style={inp} value={newCustomer.name} onFocus={inputFocus} onBlur={inputBlur}
                onChange={(e) => setNewCustomer((p) => ({ ...p, name: e.target.value }))} />
            </div>
            <div>
              <label style={lbl}>Phone Number *</label>
              <input style={inp} value={newCustomer.phone} onFocus={inputFocus} onBlur={inputBlur}
                onChange={(e) => setNewCustomer((p) => ({ ...p, phone: e.target.value }))} />
            </div>
            <div>
              <label style={lbl}>Area / City *</label>
              <input style={inp} value={newCustomer.city} onFocus={inputFocus} onBlur={inputBlur}
                onChange={(e) => setNewCustomer((p) => ({ ...p, city: e.target.value }))} />
            </div>
            <div style={{ gridColumn: "1 / -1" }}>
              <label style={lbl}>Address</label>
              <input style={inp} value={newCustomer.address} onFocus={inputFocus} onBlur={inputBlur}
                onChange={(e) => setNewCustomer((p) => ({ ...p, address: e.target.value }))} />
            </div>
            <div>
              <label style={lbl}>ID Proof Type</label>
              <Select value={newCustomer.idProofType}
                onValueChange={(v) => setNewCustomer((p) => ({ ...p, idProofType: v }))}>
                <SelectTrigger className="h-9 text-[13px] border-[#e2e8f0]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ID_PROOF_TYPES.map((t) => (
                    <SelectItem key={t} value={t}>{t}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label style={lbl}>ID Proof Number</label>
              <input style={inp} value={newCustomer.idProofNumber} onFocus={inputFocus} onBlur={inputBlur}
                onChange={(e) => setNewCustomer((p) => ({ ...p, idProofNumber: e.target.value }))} />
            </div>
          </div>
          <DialogFooter>
            <button
              onClick={() => setCreateOpen(false)}
              style={{
                background: "var(--ord-card)", color: "var(--ord-text-secondary)", border: "1px solid var(--ord-border)",
                height: "36px", padding: "0 16px", borderRadius: "6px",
                fontSize: "13px", fontWeight: 500, cursor: "pointer",
              }}
            >
              Cancel
            </button>
            <button
              onClick={handleSaveNewCustomer}
              disabled={createCustomerMutation.isPending}
              className="btn-lift"
              style={{
                background: "#2d6a9f", color: "white", border: "none",
                height: "36px", padding: "0 18px", borderRadius: "6px",
                fontSize: "13px", fontWeight: 600, cursor: "pointer",
                display: "flex", alignItems: "center", gap: "6px",
              }}
            >
              {createCustomerMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
              Save Customer
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── FIX 2: Delete confirmation dialog ─── */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="anim-scale">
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
              className="btn-lift"
              style={{ background: "#dc2626", color: "white" }}
            >
              {deleteMutation.isPending ? <Loader2 size={14} className="animate-spin mr-2" /> : null}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/* ── Shared status badge (used by other tabs) ──────────────────── */
export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, { bg: string; color: string; label: string }> = {
    receiving:  { bg: "#dbeafe", color: "#1e40af", label: "Receiving" },
    pending:    { bg: "#fef3c7", color: "#92400e", label: "Pending" },
    processing: { bg: "#ede9fe", color: "#5b21b6", label: "Processing" },
    completed:  { bg: "#dcfce7", color: "#14532d", label: "Completed" },
    delivered:  { bg: "#f1f5f9", color: "var(--ord-text-secondary)", label: "Delivered" },
    rework:     { bg: "#fee2e2", color: "#991b1b", label: "Rework" },
  };
  const s = map[status] ?? { bg: "#f1f5f9", color: "var(--ord-text-secondary)", label: status };
  return (
    <span className="badge-pop" style={{
      background: s.bg, color: s.color, fontSize: "11px", fontWeight: 600,
      padding: "2px 8px", borderRadius: "20px",
      display: "inline-flex", whiteSpace: "nowrap",
    }}>
      {s.label}
    </span>
  );
}
