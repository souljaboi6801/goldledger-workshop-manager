"use client";

import { useCallback, useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2, Plus, Save, X, RotateCcw, Printer, Search, Package, Trash2, CheckCircle } from "lucide-react";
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

/* FIX 7: a single item queued under the shared token/bill before submitting. */
interface DraftItem {
  id: string;
  modelId: string;
  modelName: string;
  weight: number;
  fineness: number;
  halfTouch: number;
  fullTouch: number;
  touchMode: "half" | "full" | "";
  length: number;
  lengthUnit: string;
  clip: string;
  seal: string;
  finalWeight: number;
  wastage: number;
  makingCharges: number;
  phoneOrder: boolean;
}

function generateBillNo() {
  return Math.random().toString(36).substring(2, 8).toUpperCase().padEnd(6, "X");
}

/* "C" + last 4 digits of timestamp + 2 random alphanumerics, e.g. "C8472KX" */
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
/* FIX 6: disabled field style (phone orders) */
const inpDisabled: React.CSSProperties = {
  height: "36px", width: "100%", borderRadius: "6px",
  border: "1px dashed #e2e8f0", background: "#f9fafb",
  padding: "0 12px", fontSize: "13px", color: "#94a3b8",
  cursor: "not-allowed", outline: "none",
};

function inputFocus(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "#2d6a9f";
  e.currentTarget.style.boxShadow = "0 0 0 3px rgba(45,106,159,0.12)";
}
function inputBlur(e: React.FocusEvent<HTMLInputElement>) {
  e.currentTarget.style.borderColor = "var(--ord-border)";
  e.currentTarget.style.boxShadow = "none";
}

/* ─── FIX 1: hover handled with React state (NO direct DOM mutation) ─── */
function HoverButton({
  baseStyle, hoverStyle, disabled, className, children, ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  baseStyle: React.CSSProperties;
  hoverStyle?: React.CSSProperties;
}) {
  const [hover, setHover] = useState(false);
  return (
    <button
      {...rest}
      type={rest.type ?? "button"}
      className={className}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={hover && !disabled && hoverStyle ? { ...baseStyle, ...hoverStyle } : baseStyle}
    >
      {children}
    </button>
  );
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
  form, name, label, placeholder = "0.000",
}: {
  form: ReturnType<typeof useForm<FormValues>>;
  name: keyof FormValues;
  label: string;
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
            <DecimalInput
              style={inp}
              placeholder={placeholder}
              value={field.value as number}
              onFocus={inputFocus}
              onBlur={inputBlur}
              onChange={(n) => field.onChange(n)}
            />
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

/* ─── FIX 1: a receiving-table row that manages its own hover via state ─── */
function ReceivingRow({
  order, index, isSelected, baseBg, count, isGroup, isFirstOfToken, canDelete, onSelect, onDelete,
}: {
  order: Order;
  index: number;
  isSelected: boolean;
  baseBg: string;
  count: number;
  isGroup: boolean;
  isFirstOfToken: boolean;
  canDelete: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  const [hover, setHover] = useState(false);
  const background = isSelected ? "var(--ord-row-sel)" : hover ? "var(--ord-row-hover)" : baseBg;
  return (
    <tr
      onClick={onSelect}
      className="anim-row"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        ["--row-index" as string]: index,
        background,
        borderBottom: "1px solid var(--ord-divider)",
        cursor: "pointer",
        borderLeft: isSelected ? "3px solid #c8960c" : "3px solid transparent",
        transition: "background-color 0.12s ease, border-left-width 0.1s ease",
      } as React.CSSProperties}
    >
      <td style={{ padding: "0 12px", height: "42px", color: "#c8960c", fontWeight: 700, whiteSpace: "nowrap" }}>
        {isFirstOfToken ? (
          <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
            {order.tokenNo}
            {isGroup && (
              <span style={{
                background: "#dbeafe", color: "#1e40af", fontSize: "9px",
                fontWeight: 700, padding: "1px 6px", borderRadius: "10px",
              }}>
                {count} items
              </span>
            )}
          </span>
        ) : (
          <span style={{ color: "#cbd5e1" }}>↳ {order.tokenNo}</span>
        )}
      </td>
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
          <HoverButton
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            title="Delete order"
            baseStyle={{
              width: "28px", height: "28px", borderRadius: "4px",
              background: "transparent", color: "#94a3b8",
              border: "none", cursor: "pointer",
              display: "inline-flex", alignItems: "center", justifyContent: "center",
              transition: "all 0.15s",
            }}
            hoverStyle={{ background: "#fee2e2", color: "#dc2626", transform: "scale(1.1)" }}
          >
            <Trash2 size={14} />
          </HoverButton>
        )}
      </td>
    </tr>
  );
}

/* ══════════════════════════════════════════════════════════════════ */
export function ReceivingTab() {
  const qc = useQueryClient();
  const [now, setNow] = useState(new Date());
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<Order | null>(null);
  const [clearAllOpen, setClearAllOpen] = useState(false);
  /* FIX 5: track when the user has manually overridden the auto-calculated weight */
  const [weightManuallyEdited, setWeightManuallyEdited] = useState(false);
  /* FIX 7: items queued under the current token/bill */
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  /* create-customer modal */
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

  /* Generate the bill number ONLY on the client (after mount) so the
     server-rendered HTML and first client render match (no hydration mismatch). */
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => {
    setIsMounted(true);
    if (!selectedOrderId) form.setValue("billNo", generateBillNo());
    // mount-only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* FIX 5: Auto-calculate WEIGHT from fineness + touch — unless the user has
     manually overridden it, or this is a phone order.
     Weight = (halfTouch * 99.5) / fineness  OR  (fullTouch * 99.9) / fineness */
  useEffect(() => {
    if (phoneOrder || weightManuallyEdited) return;
    if (!fineness || fineness <= 0) return;
    if (touchMode === "half" && halfTouch > 0) {
      form.setValue("weight", parseFloat(((halfTouch * 99.5) / fineness).toFixed(3)));
    } else if (touchMode === "full" && fullTouch > 0) {
      form.setValue("weight", parseFloat(((fullTouch * 99.9) / fineness).toFixed(3)));
    }
  }, [fineness, halfTouch, fullTouch, touchMode, phoneOrder, weightManuallyEdited, form]);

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

  /* FIX 5: manual weight entry */
  const handleWeightChange = (n: number) => {
    form.setValue("weight", n);
    setWeightManuallyEdited(true);
  };
  /* FIX 5: reset back to the auto-calculated value */
  const handleWeightReset = () => {
    setWeightManuallyEdited(false);
  };

  /* FIX 6: phone orders disable + clear the measurement fields */
  useEffect(() => {
    if (phoneOrder) {
      form.setValue("fineness", 0);
      form.setValue("halfTouch", 0);
      form.setValue("fullTouch", 0);
      form.setValue("touchMode", "");
      form.setValue("weight", 0);
      setWeightManuallyEdited(false);
    }
  }, [phoneOrder, form]);

  useEffect(() => {
    if (nextTokenData && !selectedOrderId) form.setValue("tokenNo", nextTokenData.nextToken);
  }, [nextTokenData, selectedOrderId, form]);

  /* resetForm() — fully resets including fresh bill + token + drafts */
  const resetForm = useCallback(async () => {
    setSelectedOrderId(null);
    setWeightManuallyEdited(false);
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

  /* FIX 7: clear ONLY the item-specific fields, keep customer + token + bill */
  const clearItemFields = useCallback(() => {
    form.setValue("modelId", "");
    form.setValue("weight", 0);
    form.setValue("fineness", 0);
    form.setValue("halfTouch", 0);
    form.setValue("fullTouch", 0);
    form.setValue("touchMode", "");
    form.setValue("length", 0);
    form.setValue("lengthUnit", "INCH");
    form.setValue("clip", "");
    form.setValue("seal", "");
    form.setValue("finalWeight", 0);
    form.setValue("wastage", 0);
    form.setValue("makingCharges", 0);
    form.setValue("phoneOrder", false);
    setWeightManuallyEdited(false);
  }, [form]);

  const fillCustomer = useCallback((c: Customer) => {
    form.setValue("customerId", c.id);
    form.setValue("contactNo", c.phone);
  }, [form]);

  /* open the create-customer modal pre-filled with the typed name */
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

  /* FIX 7: submit ALL draft items under one shared token/bill */
  const bulkMutation = useMutation({
    mutationFn: async () => {
      const v = form.getValues();
      const res = await fetch("/api/orders/bulk-submit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerId: v.customerId,
          tokenNo: v.tokenNo,
          billNo: v.billNo,
          contactNo: v.contactNo,
          recDate: new Date().toISOString(),
          expectedDelivery: v.expectedDelivery || null,
          items: draftItems.map((d) => ({
            modelId: d.modelId || null,
            weight: d.weight, fineness: d.fineness,
            halfTouch: d.halfTouch, fullTouch: d.fullTouch,
            length: d.length, lengthUnit: d.lengthUnit,
            clip: d.clip, seal: d.seal,
            finalWeight: d.finalWeight, wastage: d.wastage,
            makingCharges: d.makingCharges, phoneOrder: d.phoneOrder,
          })),
        }),
      });
      if (!res.ok) throw new Error((await res.json()).error ?? "Failed to submit");
      return (await res.json()) as { count: number };
    },
    onSuccess: async (data) => {
      qc.invalidateQueries({ queryKey: ["orders"] });
      qc.invalidateQueries({ queryKey: ["next-token"] });
      toast.success(`${data.count} item${data.count === 1 ? "" : "s"} submitted successfully`);
      setDraftItems([]);
      await resetForm();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  /* DELETE mutation */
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
    setWeightManuallyEdited(true); // keep the stored weight as-is when editing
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

  const validateItem = (v: FormValues): boolean => {
    if (!v.phoneOrder && (!v.weight || v.weight <= 0)) {
      toast.error("Enter a weight, or mark it as a Phone Order");
      return false;
    }
    return true;
  };

  /* FIX 7: queue the current form values as a draft item */
  const handleAddItem = () => {
    const v = form.getValues();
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
        halfTouch: v.halfTouch, fullTouch: v.fullTouch, touchMode: v.touchMode,
        length: v.length, lengthUnit: v.lengthUnit,
        clip: v.clip ?? "", seal: v.seal ?? "",
        finalWeight: v.finalWeight, wastage: v.wastage,
        makingCharges: v.makingCharges, phoneOrder: v.phoneOrder,
      },
    ]);
    clearItemFields();
  };

  const handleRemoveDraft = (id: string) => {
    setDraftItems((prev) => prev.filter((d) => d.id !== id));
  };

  const handleBulkSubmit = () => {
    const v = form.getValues();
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
    if (selectedOrderId && validateItem(v)) updateMutation.mutate({ id: selectedOrderId, data: v });
  });

  const filteredOrders = ordersData.filter(o =>
    o.customer.name.toLowerCase().includes(searchTerm.toLowerCase())
  );

  /* FIX 7: how many rows share each token (for grouped display) */
  const tokenCounts = filteredOrders.reduce<Record<number, number>>((acc, o) => {
    acc[o.tokenNo] = (acc[o.tokenNo] ?? 0) + 1;
    return acc;
  }, {});
  const seenTokens = new Set<number>();

  /* FIX 1: hover state for the SUBMIT button (no direct DOM mutation) */
  const [isSubmitHovered, setIsSubmitHovered] = useState(false);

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

              {/* FIX 6: Phone Order checkbox moved directly above Fineness */}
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
                    {phoneOrder && (
                      <p style={{
                        color: "#94a3b8", fontSize: "11px", fontStyle: "italic",
                        margin: "4px 0 0 2px",
                      }}>
                        Measurements disabled for phone orders
                      </p>
                    )}
                  </FormItem>
                )} />
              </div>

              {/* Fineness — disabled for phone orders */}
              <div style={{ gridColumn: "1 / -1" }}>
                <FormField control={form.control} name="fineness" render={({ field }) => (
                  <FormItem>
                    <label style={lbl}>Fineness *</label>
                    <FormControl>
                      <DecimalInput
                        placeholder={phoneOrder ? "Disabled for phone order" : "e.g. 92.000"}
                        disabled={phoneOrder}
                        style={phoneOrder ? inpDisabled : inp}
                        value={field.value as number}
                        onFocus={phoneOrder ? undefined : inputFocus}
                        onBlur={phoneOrder ? undefined : inputBlur}
                        onChange={(n) => field.onChange(n)}
                      />
                    </FormControl>
                  </FormItem>
                )} />
              </div>

              <div style={{ gridColumn: "1 / -1", marginTop: "-4px" }}>
                <p style={{ color: "#94a3b8", fontSize: "11px", fontStyle: "italic", margin: 0 }}>
                  Enter either Half Touch or Full Touch — not both
                </p>
              </div>

              {/* Half Touch — drives Weight; disabled for phone orders / when Full Touch used */}
              <FormField control={form.control} name="halfTouch" render={({ field }) => {
                const disabled = phoneOrder || touchMode === "full";
                return (
                  <FormItem>
                    <label style={lbl}>Half Touch</label>
                    <FormControl>
                      <DecimalInput
                        placeholder={disabled ? "Disabled" : "0.000"}
                        disabled={disabled}
                        style={disabled ? inpDisabled : inp}
                        value={field.value as number}
                        onFocus={disabled ? undefined : inputFocus}
                        onBlur={disabled ? undefined : inputBlur}
                        onChange={handleHalfTouchChange}
                      />
                    </FormControl>
                  </FormItem>
                );
              }} />

              {/* Full Touch — drives Weight; disabled for phone orders / when Half Touch used */}
              <FormField control={form.control} name="fullTouch" render={({ field }) => {
                const disabled = phoneOrder || touchMode === "half";
                return (
                  <FormItem>
                    <label style={lbl}>Full Touch</label>
                    <FormControl>
                      <DecimalInput
                        placeholder={disabled ? "Disabled" : "0.000"}
                        disabled={disabled}
                        style={disabled ? inpDisabled : inp}
                        value={field.value as number}
                        onFocus={disabled ? undefined : inputFocus}
                        onBlur={disabled ? undefined : inputBlur}
                        onChange={handleFullTouchChange}
                      />
                    </FormControl>
                  </FormItem>
                );
              }} />

              {/* FIX 5: Weight — editable numeric input with manual override + recalc */}
              <div style={{ gridColumn: "1 / -1" }}>
                <label style={lbl}>Weight (g)</label>
                <div style={{ display: "flex", gap: "8px" }}>
                  <div style={{ flex: 1 }}>
                    <DecimalInput
                      placeholder={phoneOrder ? "Disabled for phone order" : "0.000"}
                      disabled={phoneOrder}
                      style={phoneOrder ? inpDisabled : inp}
                      value={weight}
                      onFocus={phoneOrder ? undefined : inputFocus}
                      onBlur={phoneOrder ? undefined : inputBlur}
                      onChange={handleWeightChange}
                    />
                  </div>
                  <HoverButton
                    title="Recalculate from touch values"
                    onClick={handleWeightReset}
                    disabled={phoneOrder}
                    baseStyle={{
                      width: "36px", height: "36px", flexShrink: 0, borderRadius: "6px",
                      border: "1px solid var(--ord-border)", background: "var(--ord-card)",
                      color: phoneOrder ? "#cbd5e1" : "#2d6a9f",
                      cursor: phoneOrder ? "not-allowed" : "pointer",
                      display: "inline-flex", alignItems: "center", justifyContent: "center",
                    }}
                    hoverStyle={{ background: "var(--ord-row-hover)" }}
                  >
                    <RotateCcw size={14} />
                  </HoverButton>
                </div>
                <p style={{ fontSize: "11px", color: "#6b7280", margin: "4px 0 0 0" }}>
                  {weightManuallyEdited
                    ? "Manually edited — click ↺ to recalculate from touch values"
                    : "Auto-calculates from touch values; you can override it"}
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
              <NumField form={form} name="finalWeight" label="Final Weight" />

              {/* Balance shows the selected customer's current due (read-only, in grams) */}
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

              <NumField form={form} name="wastage" label="Wastage" />
              <NumField form={form} name="makingCharges" label="Making Charges" placeholder="0" />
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

            {/* FIX 7: draft items list (only in new-order mode) */}
            {!selectedOrderId && draftItems.length > 0 && (
              <div style={{
                background: "#f0f7ff", border: "1px solid #bfdbfe",
                borderRadius: "8px", padding: "12px", margin: "12px 0",
              }}>
                <p style={{
                  fontSize: "11px", fontWeight: 700, color: "#1e40af",
                  letterSpacing: "0.06em", textTransform: "uppercase", margin: "0 0 8px 0",
                }}>
                  Items in this order ({draftItems.length})
                </p>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
                  <thead>
                    <tr style={{ color: "#2d6a9f", textAlign: "left" }}>
                      <th style={{ padding: "4px 6px", fontWeight: 700 }}>#</th>
                      <th style={{ padding: "4px 6px", fontWeight: 700 }}>Model</th>
                      <th style={{ padding: "4px 6px", fontWeight: 700 }}>Weight</th>
                      <th style={{ padding: "4px 6px", fontWeight: 700 }}>Fineness</th>
                      <th style={{ padding: "4px 6px", fontWeight: 700 }}>Final Wt</th>
                      <th style={{ padding: "4px 6px", fontWeight: 700, textAlign: "center" }}>Remove</th>
                    </tr>
                  </thead>
                  <tbody>
                    {draftItems.map((d, i) => (
                      <tr key={d.id} style={{ borderTop: "1px solid #dbeafe", color: "#334155" }}>
                        <td style={{ padding: "4px 6px" }}>{i + 1}</td>
                        <td style={{ padding: "4px 6px" }}>
                          {d.modelName}{d.phoneOrder ? " (Phone)" : ""}
                        </td>
                        <td style={{ padding: "4px 6px" }}>{d.weight.toFixed(3)}</td>
                        <td style={{ padding: "4px 6px" }}>{d.fineness.toFixed(3)}</td>
                        <td style={{ padding: "4px 6px" }}>{d.finalWeight.toFixed(3)}</td>
                        <td style={{ padding: "4px 6px", textAlign: "center" }}>
                          <HoverButton
                            onClick={() => handleRemoveDraft(d.id)}
                            title="Remove item"
                            baseStyle={{
                              width: "24px", height: "24px", borderRadius: "4px",
                              background: "transparent", color: "#94a3b8", border: "none",
                              cursor: "pointer", display: "inline-flex",
                              alignItems: "center", justifyContent: "center",
                            }}
                            hoverStyle={{ background: "#fee2e2", color: "#dc2626" }}
                          >
                            <X size={14} />
                          </HoverButton>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Form>
        </div>

        {/* Form footer */}
        <div style={{
          background: "var(--ord-bg)", borderTop: "1px solid var(--ord-border)",
          padding: "12px 20px", display: "flex", gap: "8px", flexShrink: 0, flexWrap: "wrap",
        }}>
          {selectedOrderId ? (
            <>
              <HoverButton onClick={onSave} disabled={updateMutation.isPending}
                className="btn-lift"
                baseStyle={{
                  background: "#2d6a9f", color: "white", border: "none",
                  height: "36px", padding: "0 18px", borderRadius: "6px",
                  fontSize: "13px", fontWeight: 600, cursor: "pointer",
                  display: "flex", alignItems: "center", gap: "6px",
                }}
                hoverStyle={{ background: "#1e4f7a" }}
              >
                {updateMutation.isPending ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
                <span>SAVE</span>
              </HoverButton>
              <HoverButton onClick={resetForm}
                className="btn-lift"
                baseStyle={{
                  background: "var(--ord-card)", color: "var(--ord-text-secondary)",
                  border: "1px solid var(--ord-border)", height: "36px", padding: "0 16px",
                  borderRadius: "6px", fontSize: "13px", fontWeight: 500,
                  cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
                }}
                hoverStyle={{ background: "var(--ord-row-hover)" }}
              >
                <X size={13} /> <span>CANCEL</span>
              </HoverButton>
            </>
          ) : (
            <>
              {/* FIX 7: ADD ITEM */}
              <HoverButton onClick={handleAddItem}
                className="btn-lift"
                baseStyle={{
                  background: "white", color: "#2d6a9f", border: "1px solid #2d6a9f",
                  height: "36px", padding: "0 16px", borderRadius: "6px",
                  fontSize: "13px", fontWeight: 600, cursor: "pointer",
                  display: "flex", alignItems: "center", gap: "6px",
                }}
                hoverStyle={{ background: "#e8f4fd" }}
              >
                <Plus size={14} /> <span>ADD ITEM</span>
              </HoverButton>

              {/* FIX 1 + FIX 7: SUBMIT TO PENDING — state-based hover, stable text wrapper */}
              <button
                onMouseEnter={() => setIsSubmitHovered(true)}
                onMouseLeave={() => setIsSubmitHovered(false)}
                disabled={draftItems.length === 0 || bulkMutation.isPending}
                onClick={handleBulkSubmit}
                className="btn-lift"
                style={{
                  background: draftItems.length === 0
                    ? "#9ca3af"
                    : isSubmitHovered
                      ? "#1e4f7a"
                      : "#2d6a9f",
                  color: "white",
                  border: "none",
                  borderRadius: "6px",
                  height: "36px",
                  padding: "0 18px",
                  fontWeight: 700,
                  fontSize: "13px",
                  cursor: draftItems.length === 0 ? "not-allowed" : "pointer",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "6px",
                  transition: "background 0.15s ease",
                }}
              >
                <span style={{ display: "inline-flex", alignItems: "center", gap: "6px" }}>
                  {bulkMutation.isPending ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle size={14} />
                  )}
                  <span>
                    SUBMIT TO PENDING{draftItems.length > 0 ? ` (${draftItems.length})` : ""}
                  </span>
                </span>
              </button>

              {/* FIX 7: CLEAR ALL */}
              <HoverButton onClick={() => setClearAllOpen(true)}
                className="btn-lift"
                baseStyle={{
                  background: "var(--ord-card)", color: "var(--ord-text-secondary)",
                  border: "1px solid var(--ord-border)", height: "36px", padding: "0 16px",
                  borderRadius: "6px", fontSize: "13px", fontWeight: 500,
                  cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
                }}
                hoverStyle={{ background: "var(--ord-row-hover)" }}
              >
                <RotateCcw size={13} /> <span>CLEAR ALL</span>
              </HoverButton>
            </>
          )}

          <HoverButton onClick={() => window.print()}
            className="btn-lift"
            baseStyle={{
              background: "var(--ord-card)", color: "#2d6a9f",
              border: "1px solid #2d6a9f", height: "36px", padding: "0 16px",
              borderRadius: "6px", fontSize: "13px", fontWeight: 500,
              cursor: "pointer", display: "flex", alignItems: "center", gap: "6px",
              marginLeft: "auto",
            }}
            hoverStyle={{ background: "var(--ord-row-hover)" }}
          >
            <Printer size={13} /> <span>PRINT</span>
          </HoverButton>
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
                  const count = tokenCounts[order.tokenNo] ?? 1;
                  const isGroup = count > 1;
                  const isFirstOfToken = !seenTokens.has(order.tokenNo);
                  seenTokens.add(order.tokenNo);
                  const baseBg = isGroup
                    ? "#fafbff"
                    : (i % 2 === 0 ? "var(--ord-row)" : "var(--ord-row-alt)");
                  return (
                    <ReceivingRow
                      key={order.id}
                      order={order}
                      index={i}
                      isSelected={selectedOrderId === order.id}
                      baseBg={baseBg}
                      count={count}
                      isGroup={isGroup}
                      isFirstOfToken={isFirstOfToken}
                      canDelete={order.status === "receiving"}
                      onSelect={() => handleRowClick(order)}
                      onDelete={() => setDeleteTarget(order)}
                    />
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* ─── Create new customer dialog ─── */}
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

      {/* ─── Delete confirmation dialog ─── */}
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

      {/* ─── FIX 7: Clear-all confirmation dialog ─── */}
      <AlertDialog open={clearAllOpen} onOpenChange={setClearAllOpen}>
        <AlertDialogContent className="anim-scale">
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
              className="btn-lift"
              style={{ background: "#dc2626", color: "white" }}
            >
              Clear All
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
