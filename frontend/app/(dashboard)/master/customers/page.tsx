"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil, Trash2, MessageSquare, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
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
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { apiFetch, readError } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import type { Customer, Order } from "@/types";

function formatRelativeTime(date: string | Date): string {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}
function isRecent(date: string | Date): boolean {
  return (Date.now() - new Date(date).getTime()) / 3600000 < 24;
}

const customerSchema = z.object({
  name: z.string().min(1, "Name required"),
  phone: z.string().optional(),
  city: z.string().optional(),
  address: z.string().optional(),
});

type CustomerForm = z.infer<typeof customerSchema>;

type CustomerWithDue = Customer & {
  orders?: Order[];
  totalDue?: number;
};

export default function CustomersPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [sendingAlert, setSendingAlert] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CustomerWithDue | null>(null);

  const form = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: { name: "", phone: "", city: "", address: "" },
  });

  const { data: customersData, isLoading } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=500");
      const json = await res.json();
      return json.data as Customer[];
    },
  });

  const { data: ordersData } = useQuery({
    queryKey: ["orders-all"],
    queryFn: async () => {
      const res = await fetch("/api/orders?pageSize=1000");
      const json = await res.json();
      return json.data as Order[];
    },
  });

  const customersWithDue: CustomerWithDue[] = (customersData ?? []).map((c) => {
    const customerOrders = (ordersData ?? []).filter((o) => o.customerId === c.id);
    // Use the authoritative customer.totalDue (maintained by complete/due routes)
    return { ...c, orders: customerOrders, totalDue: c.totalDue ?? 0 };
  });

  const createMutation = useMutation({
    mutationFn: async (data: CustomerForm) => {
      const res = await apiFetch("/customers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Customer added successfully");
      setDialogOpen(false);
      form.reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<CustomerForm> }) => {
      const res = await apiFetch(`/customers/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
      return res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Customer updated");
      setDialogOpen(false);
      setEditingCustomer(null);
      form.reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/customers/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Customer deleted");
      setDeleteTarget(null);
    },
    onError: (e: Error) => {
      toast.error(e.message);
      setDeleteTarget(null);
    },
  });

  const handleSendAlert = async (customer: CustomerWithDue) => {
    if (!customer.totalDue) return;
    // Soft warning to avoid duplicate reminders within 24h.
    if (customer.lastWhatsAppAlertAt && isRecent(customer.lastWhatsAppAlertAt)) {
      const ok = window.confirm(`This customer was already alerted ${formatRelativeTime(customer.lastWhatsAppAlertAt)} ago. Send another reminder anyway?`);
      if (!ok) return;
    }
    setSendingAlert(customer.id);
    try {
      // Use the tracking endpoint so lastWhatsAppAlertAt is recorded.
      const res = await fetch("/api/whatsapp/send-alert", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ customerId: customer.id }),
      });
      const data = await res.json();
      if (res.ok && data.skipped) {
        toast.error(`${customer.name} has no phone number on file`);
      } else if (res.ok) {
        toast.success(`WhatsApp alert sent to ${customer.name}`);
        queryClient.invalidateQueries({ queryKey: ["customers"] });
      } else {
        toast.error(data.error ?? "Failed to send");
      }
    } finally {
      setSendingAlert(null);
    }
  };

  const openCreate = () => {
    setEditingCustomer(null);
    form.reset({ name: "", phone: "", city: "", address: "" });
    setDialogOpen(true);
  };

  const openEdit = (customer: Customer) => {
    setEditingCustomer(customer);
    form.reset({
      name: customer.name,
      phone: customer.phone ?? "",
      city: customer.city ?? "",
      address: customer.address ?? "",
    });
    setDialogOpen(true);
  };

  const onSubmit = (values: CustomerForm) => {
    if (editingCustomer) {
      updateMutation.mutate({ id: editingCustomer.id, data: values });
    } else {
      createMutation.mutate(values);
    }
  };

  const columns: ColumnDef<CustomerWithDue>[] = [
    { accessorKey: "customerCode", header: "Customer ID", cell: ({ row }) => row.original.customerCode ?? "—" },
    { accessorKey: "name", header: "Name" },
    { accessorKey: "phone", header: "Phone", cell: ({ row }) => row.original.phone
        ? row.original.phone
        : <span style={{ color: "#94a3b8", fontStyle: "italic" }}>No phone</span> },
    { accessorKey: "city", header: "City", cell: ({ row }) => row.original.city ?? "—" },
    {
      accessorKey: "totalDue",
      header: "Total Due",
      cell: ({ row }) => {
        const due = row.original.totalDue ?? 0;
        const pos = due > 0, neg = due < 0;
        const bg = pos ? "#dc2626" : neg ? "#2563aa" : "#e2e8f0";
        const color = pos || neg ? "#ffffff" : "#64748b";
        const text = pos
          ? `↑ ${Math.abs(due).toFixed(3)}g`
          : neg
          ? `↓ ${Math.abs(due).toFixed(3)}g`
          : "✓ Clear";
        return (
          <span style={{
            background: bg, color, borderRadius: "4px", padding: "3px 10px",
            fontSize: "12px", fontWeight: 700, whiteSpace: "nowrap",
          }}>
            {text}
          </span>
        );
      },
    },
    {
      id: "lastAlert",
      header: "Last Alert",
      cell: ({ row }) => {
        const at = row.original.lastWhatsAppAlertAt;
        return at ? (
          <span style={{ fontSize: "11px", color: isRecent(at) ? "#d97706" : "#94a3b8", display: "inline-flex", alignItems: "center", gap: "4px", whiteSpace: "nowrap" }}>
            <MessageSquare size={12} /> Alerted {formatRelativeTime(at)}
          </span>
        ) : (
          <span style={{ fontSize: "11px", color: "#cbd5e1" }}>No alerts sent</span>
        );
      },
    },
    {
      accessorKey: "createdAt",
      header: "Joined",
      cell: ({ row }) => formatDate(row.original.createdAt),
    },
    {
      id: "actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          {(row.original.totalDue ?? 0) > 0 && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => handleSendAlert(row.original)}
              disabled={sendingAlert === row.original.id}
              className="gap-1 text-green-600 border-green-300 hover:bg-green-50 btn-lift"
            >
              {sendingAlert === row.original.id ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <MessageSquare className="h-3 w-3" />
              )}
              WhatsApp
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => openEdit(row.original)} className="btn-lift">
            <Pencil className="h-4 w-4" />
          </Button>
          <button
            onClick={() => setDeleteTarget(row.original)}
            title="Delete customer"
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
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 anim-fade">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Users className="h-6 w-6 text-[#c8960c]" /> Customers
          </h2>
          <p className="text-muted-foreground text-sm mt-1">Manage customer information</p>
        </div>
        <Button onClick={openCreate} className="bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white btn-lift">
          <Plus className="mr-2 h-4 w-4" /> Add Customer
        </Button>
      </div>

      <DataTable
        columns={columns}
        data={customersWithDue}
        searchKey="name"
        searchPlaceholder="Search customers..."
        isLoading={isLoading}
      />

      {/* Create / Edit dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md anim-scale">
          <DialogHeader>
            <DialogTitle>{editingCustomer ? "Edit Customer" : "Add Customer"}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel>Name *</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="phone"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Phone</FormLabel>
                      <FormControl><Input {...field} type="tel" /></FormControl>
                      <p style={{ color: "#94a3b8", fontSize: "11px", margin: "4px 0 0 0" }}>
                        Optional — required for WhatsApp notifications
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="city"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>City</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="address"
                  render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel>Address</FormLabel>
                      <FormControl><Input {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  className="bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white btn-lift"
                  disabled={createMutation.isPending || updateMutation.isPending}
                >
                  {(createMutation.isPending || updateMutation.isPending) && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  {editingCustomer ? "Update" : "Create"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="anim-scale">
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Customer</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>
                  Are you sure you want to delete <strong>{deleteTarget.name}</strong>?
                  All associated orders and due records will also be affected. This cannot be undone.
                </>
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
              style={{ background: "#dc2626", color: "white" }}
              className="btn-lift"
            >
              {deleteMutation.isPending && <Loader2 size={14} className="animate-spin mr-2" />}
              Delete Customer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
