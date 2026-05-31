"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, Download, TrendingUp, Users, Package, Truck } from "lucide-react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DataTable } from "@/components/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { formatCurrency, formatDate } from "@/lib/utils";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";
import { ColumnDef } from "@tanstack/react-table";
import type { Order } from "@/types";
import { Badge } from "@/components/ui/badge";
import type { OrderStatus } from "@/types";

const statusVariant: Record<OrderStatus, string> = {
  receiving: "info", pending: "warning", processing: "secondary",
  completed: "success", delivery: "gold", due: "destructive",
};

function exportToCSV(data: Record<string, unknown>[], filename: string) {
  if (!data.length) return;
  const headers = Object.keys(data[0]);
  const csv = [
    headers.join(","),
    ...data.map((row) =>
      headers.map((h) => JSON.stringify(row[h] ?? "")).join(",")
    ),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${filename}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export default function ReportsPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const { data: monthlyData, isLoading: monthlyLoading } = useQuery({
    queryKey: ["reports-monthly", year],
    queryFn: async () => {
      const res = await fetch(`/api/reports?type=monthly&year=${year}`);
      return (await res.json()).data;
    },
  });

  const { data: topCustomers, isLoading: customersLoading } = useQuery({
    queryKey: ["reports-top-customers"],
    queryFn: async () => {
      const res = await fetch("/api/reports?type=top-customers");
      return (await res.json()).data;
    },
  });

  const { data: employeeData, isLoading: employeeLoading } = useQuery({
    queryKey: ["reports-employees"],
    queryFn: async () => {
      const res = await fetch("/api/reports?type=employee");
      return (await res.json()).data;
    },
  });

  const orderParams = new URLSearchParams();
  if (startDate) orderParams.set("startDate", startDate);
  if (endDate) orderParams.set("endDate", endDate);
  if (statusFilter && statusFilter !== "all") orderParams.set("status", statusFilter);

  const { data: orderReports, isLoading: ordersLoading } = useQuery({
    queryKey: ["reports-orders", startDate, endDate, statusFilter],
    queryFn: async () => {
      const res = await fetch(`/api/reports?${orderParams.toString()}`);
      return (await res.json()).data as Order[];
    },
  });

  const deliveryOrders = (orderReports ?? []).filter((o) => o.status === "delivery");

  const orderColumns: ColumnDef<Order>[] = [
    { id: "customerName", accessorFn: (row) => row.customer?.name ?? "", header: "Customer", cell: ({ row }) => row.original.customer?.name ?? "—" },
    { accessorKey: "karat", header: "Karat" },
    { accessorKey: "weightGrams", header: "Weight", cell: ({ row }) => `${row.original.weightGrams}g` },
    { accessorKey: "totalAmount", header: "Total", cell: ({ row }) => formatCurrency(row.original.totalAmount) },
    { accessorKey: "dueAmount", header: "Due", cell: ({ row }) => row.original.dueAmount > 0 ? formatCurrency(row.original.dueAmount) : "—" },
    { accessorKey: "status", header: "Status", cell: ({ row }) => <Badge variant={statusVariant[row.original.status] as "default"}>{row.original.status}</Badge> },
    { accessorKey: "orderDate", header: "Date", cell: ({ row }) => formatDate(row.original.orderDate) },
    { id: "employeeName", accessorFn: (row) => row.employee?.name ?? "", header: "Employee", cell: ({ row }) => row.original.employee?.name ?? "—" },
  ];

  const topCustomerColumns: ColumnDef<Record<string, unknown>>[] = [
    { accessorKey: "customer.name", header: "Customer", cell: ({ row }) => (row.original.customer as { name: string })?.name ?? "—" },
    { accessorKey: "customer.phone", header: "Phone", cell: ({ row }) => (row.original.customer as { phone: string })?.phone ?? "—" },
    { accessorKey: "_count.id", header: "Orders", cell: ({ row }) => (row.original._count as { id: number })?.id ?? 0 },
    { accessorKey: "_sum.totalAmount", header: "Total Spend", cell: ({ row }) => formatCurrency((row.original._sum as { totalAmount: number })?.totalAmount ?? 0) },
  ];

  const employeeColumns: ColumnDef<Record<string, unknown>>[] = [
    { accessorKey: "employee.name", header: "Employee", cell: ({ row }) => (row.original.employee as { name: string })?.name ?? "Unassigned" },
    { accessorKey: "employee.role", header: "Role", cell: ({ row }) => (row.original.employee as { role: string })?.role ?? "—" },
    { accessorKey: "_count.id", header: "Orders Handled", cell: ({ row }) => (row.original._count as { id: number })?.id ?? 0 },
    { accessorKey: "_sum.totalAmount", header: "Revenue", cell: ({ row }) => formatCurrency((row.original._sum as { totalAmount: number })?.totalAmount ?? 0) },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold flex items-center gap-2">
          <FileText className="h-6 w-6 text-[#B8860B]" /> Reports
        </h2>
        <p className="text-muted-foreground text-sm mt-1">Analytics and business insights</p>
      </div>

      <Tabs defaultValue="monthly">
        <TabsList className="flex flex-wrap h-auto gap-1">
          <TabsTrigger value="monthly"><TrendingUp className="mr-1 h-3 w-3" />Monthly</TabsTrigger>
          <TabsTrigger value="orders"><Package className="mr-1 h-3 w-3" />Orders</TabsTrigger>
          <TabsTrigger value="customers"><Users className="mr-1 h-3 w-3" />Customers</TabsTrigger>
          <TabsTrigger value="delivery"><Truck className="mr-1 h-3 w-3" />Delivery</TabsTrigger>
          <TabsTrigger value="employees"><Users className="mr-1 h-3 w-3" />Employees</TabsTrigger>
        </TabsList>

        {/* Monthly */}
        <TabsContent value="monthly" className="space-y-4">
          <div className="flex items-center gap-4">
            <Select value={String(year)} onValueChange={(v) => setYear(parseInt(v))}>
              <SelectTrigger className="w-32"><SelectValue /></SelectTrigger>
              <SelectContent>
                {[2023, 2024, 2025, 2026].map((y) => <SelectItem key={y} value={String(y)}>{y}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Revenue vs Expense — {year}</CardTitle></CardHeader>
            <CardContent>
              {monthlyLoading ? <Skeleton className="h-80 w-full" /> : (
                <ResponsiveContainer width="100%" height={320}>
                  <BarChart data={monthlyData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="month" />
                    <YAxis tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} />
                    <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                    <Legend />
                    <Bar dataKey="revenue" name="Revenue" fill="#B8860B" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="expense" name="Expense" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Orders */}
        <TabsContent value="orders" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <Input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="w-40" placeholder="From" />
            <Input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="w-40" placeholder="To" />
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-36"><SelectValue placeholder="All statuses" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {["receiving","pending","processing","completed","delivery","due"].map((s) => (
                  <SelectItem key={s} value={s} className="capitalize">{s}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              variant="outline"
              onClick={() => exportToCSV(
                (orderReports ?? []).map((o) => ({
                  Customer: o.customer?.name, Phone: o.customer?.phone, Karat: o.karat,
                  Weight: o.weightGrams, Total: o.totalAmount, Due: o.dueAmount,
                  Status: o.status, Date: formatDate(o.orderDate),
                })),
                "order-report"
              )}
            >
              <Download className="mr-2 h-4 w-4" /> Export CSV
            </Button>
          </div>
          <DataTable columns={orderColumns} data={orderReports ?? []} isLoading={ordersLoading} />
        </TabsContent>

        {/* Top Customers */}
        <TabsContent value="customers">
          <div className="flex justify-end mb-4">
            <Button variant="outline" onClick={() => exportToCSV(topCustomers ?? [], "top-customers")}>
              <Download className="mr-2 h-4 w-4" /> Export CSV
            </Button>
          </div>
          <DataTable columns={topCustomerColumns} data={topCustomers ?? []} isLoading={customersLoading} />
        </TabsContent>

        {/* Delivery */}
        <TabsContent value="delivery">
          <DataTable columns={orderColumns} data={deliveryOrders} isLoading={ordersLoading} />
        </TabsContent>

        {/* Employees */}
        <TabsContent value="employees">
          <DataTable columns={employeeColumns} data={employeeData ?? []} isLoading={employeeLoading} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
