"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil, Loader2, ShoppingBag } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Combobox } from "@/components/ui/combobox";
import { formatCurrency, formatDate, calculateOrderTotal } from "@/lib/utils";
import type { Order, Customer, GoldModel, Employee, GoldRate, OrderStatus } from "@/types";
import { ORDER_STATUSES, KARAT_OPTIONS } from "@/types";

const orderSchema = z.object({
  customerId: z.string().min(1, "Customer required"),
  modelId: z.string().optional(),
  employeeId: z.string().optional(),
  karat: z.string().min(1, "Karat required"),
  weightGrams: z.number().positive("Weight must be positive"),
  advancePaid: z.number().min(0),
  totalAmount: z.number().min(0),
  dueAmount: z.number().min(0),
  status: z.enum(["receiving", "pending", "processing", "completed", "delivery", "due"]),
  deliveryDate: z.string().optional(),
  notes: z.string().optional(),
});

type OrderForm = z.infer<typeof orderSchema>;

const statusVariant: Record<OrderStatus, string> = {
  receiving: "info",
  pending: "warning",
  processing: "secondary",
  completed: "success",
  delivery: "gold",
  due: "destructive",
};

export default function OrdersPage() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<OrderStatus>("pending");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const form = useForm<OrderForm>({
    resolver: zodResolver(orderSchema),
    defaultValues: {
      customerId: "", modelId: "", employeeId: "", karat: "22K",
      weightGrams: 0, advancePaid: 0, totalAmount: 0, dueAmount: 0,
      status: "pending", deliveryDate: "", notes: "",
    },
  });

  const { data: ordersData, isLoading } = useQuery({
    queryKey: ["orders", activeTab],
    queryFn: async () => {
      const res = await fetch(`/api/orders?status=${activeTab}&pageSize=200`);
      return (await res.json()).data as Order[];
    },
  });

  const { data: customers } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await fetch("/api/customers?pageSize=500");
      const json = await res.json();
      return json.data as Customer[];
    },
  });

  const { data: models } = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const res = await fetch("/api/models");
      const json = await res.json();
      return json.data as GoldModel[];
    },
  });

  const { data: employees } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const res = await fetch("/api/employees");
      const json = await res.json();
      return json.data as Employee[];
    },
  });

  const { data: rates } = useQuery({
    queryKey: ["rates"],
    queryFn: async () => {
      const res = await fetch("/api/rates");
      const json = await res.json();
      return json.data as GoldRate[];
    },
  });

  const getLatestRate = (karat: string) => {
    const kRates = (rates ?? []).filter((r) => r.karat === karat);
    if (!kRates.length) return 0;
    return kRates.reduce((a, b) =>
      new Date(a.updatedAt as Date) > new Date(b.updatedAt as Date) ? a : b
    ).ratePerGram;
  };

  const watchedKarat = form.watch("karat");
  const watchedWeight = form.watch("weightGrams");
  const watchedModelId = form.watch("modelId");
  const watchedAdvance = form.watch("advancePaid");

  const selectedModel = models?.find((m) => m.id === watchedModelId);
  const calculatedTotal = watchedWeight > 0
    ? calculateOrderTotal(watchedWeight, getLatestRate(watchedKarat), selectedModel?.makingChargePercent ?? 10)
    : 0;

  const createMutation = useMutation({
    mutationFn: async (data: OrderForm) => {
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order created");
      setDialogOpen(false);
      form.reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<OrderForm> }) => {
      const res = await fetch(`/api/orders/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      toast.success("Order updated");
      setDialogOpen(false);
      setEditingOrder(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openCreate = () => {
    setEditingOrder(null);
    form.reset({ customerId: "", modelId: "", employeeId: "", karat: "22K", weightGrams: 0, advancePaid: 0, totalAmount: 0, dueAmount: 0, status: activeTab, deliveryDate: "", notes: "" });
    setDialogOpen(true);
  };

  const openEdit = (order: Order) => {
    setEditingOrder(order);
    form.reset({
      customerId: order.customerId,
      modelId: order.modelId ?? "",
      employeeId: order.employeeId ?? "",
      karat: order.karat,
      weightGrams: order.weightGrams,
      advancePaid: order.advancePaid,
      totalAmount: order.totalAmount,
      dueAmount: order.dueAmount,
      status: order.status,
      deliveryDate: order.deliveryDate ? new Date(order.deliveryDate).toISOString().split("T")[0] : "",
      notes: order.notes ?? "",
    });
    setDialogOpen(true);
  };

  const onSubmit = (values: OrderForm) => {
    const total = calculatedTotal || values.totalAmount;
    const due = Math.max(0, total - values.advancePaid);
    const payload = { ...values, totalAmount: total, dueAmount: due };

    if (editingOrder) {
      updateMutation.mutate({ id: editingOrder.id, data: payload });
    } else {
      createMutation.mutate(payload);
    }
  };

  const columns: ColumnDef<Order>[] = [
    { id: "customerName", accessorFn: (row) => row.customer?.name ?? "", header: "Customer", cell: ({ row }) => row.original.customer?.name ?? "—" },
    { accessorKey: "karat", header: "Karat" },
    { accessorKey: "weightGrams", header: "Weight", cell: ({ row }) => `${row.original.weightGrams}g` },
    { accessorKey: "totalAmount", header: "Total", cell: ({ row }) => formatCurrency(row.original.totalAmount) },
    {
      accessorKey: "dueAmount",
      header: "Due",
      cell: ({ row }) => row.original.dueAmount > 0 ? (
        <span className="text-destructive font-medium">{formatCurrency(row.original.dueAmount)}</span>
      ) : <Badge variant="success">Paid</Badge>,
    },
    {
      accessorKey: "status",
      header: "Status",
      cell: ({ row }) => (
        <Select
          value={row.original.status}
          onValueChange={(v) => updateMutation.mutate({ id: row.original.id, data: { status: v as OrderStatus } })}
        >
          <SelectTrigger className="h-8 w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {ORDER_STATUSES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
          </SelectContent>
        </Select>
      ),
    },
    { accessorKey: "orderDate", header: "Date", cell: ({ row }) => formatDate(row.original.orderDate) },
    {
      id: "actions",
      cell: ({ row }) => (
        <Button size="sm" variant="ghost" onClick={() => openEdit(row.original)}>
          <Pencil className="h-4 w-4" />
        </Button>
      ),
    },
  ];

  const customerOptions = (customers ?? []).map((c: Customer) => ({ value: c.id, label: `${c.name} (${c.phone})` }));
  const modelOptions = (models ?? []).map((m: GoldModel) => ({ value: m.id, label: `${m.code} - ${m.name}` }));
  const employeeOptions = (employees ?? []).map((e: Employee) => ({ value: e.id, label: e.name }));

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <ShoppingBag className="h-6 w-6 text-[#B8860B]" /> Orders
          </h2>
          <p className="text-muted-foreground text-sm mt-1">Manage all orders by status</p>
        </div>
        <Button onClick={openCreate} className="bg-[#B8860B] hover:bg-[#8B6914] text-white">
          <Plus className="mr-2 h-4 w-4" /> New Order
        </Button>
      </div>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as OrderStatus)}>
        <TabsList className="flex flex-wrap gap-1 h-auto">
          {ORDER_STATUSES.map((s) => (
            <TabsTrigger key={s} value={s} className="capitalize">{s}</TabsTrigger>
          ))}
        </TabsList>
        {ORDER_STATUSES.map((s) => (
          <TabsContent key={s} value={s}>
            <DataTable
              columns={columns}
              data={activeTab === s ? (ordersData ?? []) : []}
              searchKey="customerName"
              searchPlaceholder="Search by customer..."
              isLoading={isLoading && activeTab === s}
            />
          </TabsContent>
        ))}
      </Tabs>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editingOrder ? "Edit Order" : "New Order"}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField control={form.control} name="customerId" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Customer *</FormLabel>
                    <FormControl>
                      <Combobox options={customerOptions} value={field.value} onValueChange={field.onChange} placeholder="Search customer..." searchPlaceholder="Search..." />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="modelId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Model</FormLabel>
                    <FormControl>
                      <Combobox options={modelOptions} value={field.value ?? ""} onValueChange={field.onChange} placeholder="Select model..." />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="employeeId" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Employee</FormLabel>
                    <FormControl>
                      <Combobox options={employeeOptions} value={field.value ?? ""} onValueChange={field.onChange} placeholder="Select employee..." />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="karat" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Karat *</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>{KARAT_OPTIONS.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}</SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="weightGrams" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Weight (g) *</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        {...field}
                        onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />

                {calculatedTotal > 0 && (
                  <div className="col-span-2 rounded-md bg-amber-50 dark:bg-amber-950/20 border border-amber-200 p-3">
                    <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
                      Calculated Total: <span className="font-bold">{formatCurrency(calculatedTotal)}</span>
                      <span className="ml-2 text-xs text-muted-foreground">
                        (Rate: {formatCurrency(getLatestRate(watchedKarat))}/g × {watchedWeight}g + {selectedModel?.makingChargePercent ?? 10}% making)
                      </span>
                    </p>
                  </div>
                )}

                <FormField control={form.control} name="advancePaid" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Advance Paid (₹)</FormLabel>
                    <FormControl>
                      <Input
                        type="number"
                        step="0.01"
                        {...field}
                        onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="status" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Status</FormLabel>
                    <Select onValueChange={field.onChange} value={field.value}>
                      <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                      <SelectContent>{ORDER_STATUSES.map((s) => <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>)}</SelectContent>
                    </Select>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="deliveryDate" render={({ field }) => (
                  <FormItem>
                    <FormLabel>Delivery Date</FormLabel>
                    <FormControl><Input type="date" {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
                <FormField control={form.control} name="notes" render={({ field }) => (
                  <FormItem className="col-span-2">
                    <FormLabel>Notes</FormLabel>
                    <FormControl><Input placeholder="Any special instructions..." {...field} /></FormControl>
                    <FormMessage />
                  </FormItem>
                )} />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button type="submit" className="bg-[#B8860B] hover:bg-[#8B6914] text-white" disabled={createMutation.isPending || updateMutation.isPending}>
                  {(createMutation.isPending || updateMutation.isPending) && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  {editingOrder ? "Update" : "Create"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
