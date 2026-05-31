"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Users,
  ShoppingBag,
  AlertCircle,
  TrendingUp,
  MessageSquare,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { formatCurrency, formatDate } from "@/lib/utils";
import { toast } from "sonner";
import type { Order, OrderStatus } from "@/types";

const statusColors: Record<OrderStatus, string> = {
  receiving: "info",
  pending: "warning",
  processing: "secondary",
  completed: "success",
  delivery: "gold",
  due: "destructive",
};

function StatCard({
  title,
  value,
  icon: Icon,
  isLoading,
  subtitle,
}: {
  title: string;
  value: string | number;
  icon: React.ComponentType<{ className?: string }>;
  isLoading?: boolean;
  subtitle?: string;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle>
        <Icon className="h-4 w-4 text-[#B8860B]" />
      </CardHeader>
      <CardContent>
        {isLoading ? (
          <Skeleton className="h-8 w-24" />
        ) : (
          <>
            <div className="text-2xl font-bold">{value}</div>
            {subtitle && <p className="text-xs text-muted-foreground mt-1">{subtitle}</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const [sendingAll, setSendingAll] = useState(false);

  const { data: ordersData, isLoading: ordersLoading } = useQuery({
    queryKey: ["orders-recent"],
    queryFn: async () => {
      const res = await fetch("/api/orders?pageSize=10");
      const json = await res.json();
      return json.data as Order[];
    },
  });

  const { data: customersData, isLoading: customersLoading } = useQuery({
    queryKey: ["customers-count"],
    queryFn: async () => {
      const res = await fetch("/api/customers?pageSize=1");
      const json = await res.json();
      return json.total as number;
    },
  });

  const { data: dueOrders } = useQuery({
    queryKey: ["orders-due"],
    queryFn: async () => {
      const res = await fetch("/api/orders?status=due&pageSize=100");
      const json = await res.json();
      return json.data as Order[];
    },
  });

  const { data: pendingOrders } = useQuery({
    queryKey: ["orders-pending"],
    queryFn: async () => {
      const res = await fetch("/api/orders?status=pending&pageSize=1");
      const json = await res.json();
      return json.total as number;
    },
  });

  const { data: ratesData } = useQuery({
    queryKey: ["gold-rates"],
    queryFn: async () => {
      const res = await fetch("/api/rates");
      const json = await res.json();
      return json.data as { karat: string; ratePerGram: number; updatedAt: string }[];
    },
  });

  const { data: monthlyData } = useQuery({
    queryKey: ["reports-monthly"],
    queryFn: async () => {
      const res = await fetch(`/api/reports?type=monthly&year=${new Date().getFullYear()}`);
      const json = await res.json();
      return json.data;
    },
  });

  const latestRate22K = ratesData
    ?.filter((r) => r.karat === "22K")
    .sort((a, b) => new Date(b.updatedAt ?? 0).getTime() - new Date(a.updatedAt ?? 0).getTime())[0];

  const uniqueDueCustomers = new Set(dueOrders?.map((o) => o.customerId)).size;

  const handleSendAllAlerts = async () => {
    setSendingAll(true);
    try {
      const res = await fetch("/api/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bulk: true }),
      });
      const json = await res.json();
      if (res.ok) {
        toast.success(`Sent ${json.sent} alerts (${json.failed} failed)`);
      } else {
        toast.error(json.error ?? "Failed to send alerts");
      }
    } catch {
      toast.error("Failed to send alerts");
    } finally {
      setSendingAll(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold tracking-tight">Dashboard</h2>
        <p className="text-muted-foreground">Overview of your jewellery shop</p>
      </div>

      {/* Due Alert Banner */}
      {uniqueDueCustomers > 0 && (
        <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 dark:bg-amber-950/20 dark:border-amber-800 p-4 gap-4">
          <div className="flex items-center gap-3">
            <AlertCircle className="h-5 w-5 text-amber-600 shrink-0" />
            <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
              {uniqueDueCustomers} customer{uniqueDueCustomers > 1 ? "s have" : " has"} pending dues.
            </p>
          </div>
          <Button
            size="sm"
            onClick={handleSendAllAlerts}
            disabled={sendingAll}
            className="bg-[#B8860B] hover:bg-[#8B6914] text-white shrink-0"
          >
            {sendingAll ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <MessageSquare className="mr-2 h-4 w-4" />
            )}
            Send All WhatsApp Alerts
          </Button>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          title="Total Customers"
          value={customersData ?? 0}
          icon={Users}
          isLoading={customersLoading}
        />
        <StatCard
          title="Today's Rate (22K)"
          value={latestRate22K ? formatCurrency(latestRate22K.ratePerGram) + "/g" : "—"}
          icon={TrendingUp}
        />
        <StatCard
          title="Due Customers"
          value={uniqueDueCustomers}
          icon={AlertCircle}
          subtitle="Customers with pending dues"
        />
        <StatCard
          title="Pending Orders"
          value={pendingOrders ?? 0}
          icon={ShoppingBag}
          subtitle="Awaiting processing"
        />
      </div>

      {/* Monthly Revenue Chart */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Monthly Revenue vs Expense ({new Date().getFullYear()})</CardTitle>
        </CardHeader>
        <CardContent>
          {monthlyData ? (
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={monthlyData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" className="stroke-muted" />
                <XAxis dataKey="month" className="text-xs" />
                <YAxis className="text-xs" tickFormatter={(v) => `₹${(v / 1000).toFixed(0)}k`} />
                <Tooltip
                  formatter={(value) => formatCurrency(Number(value))}
                  contentStyle={{ fontSize: "12px" }}
                />
                <Legend />
                <Bar dataKey="revenue" name="Revenue" fill="#B8860B" radius={[4, 4, 0, 0]} />
                <Bar dataKey="expense" name="Expense" fill="#94a3b8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <Skeleton className="h-[280px] w-full" />
          )}
        </CardContent>
      </Card>

      {/* Recent Orders */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Recent Orders</CardTitle>
        </CardHeader>
        <CardContent>
          {ordersLoading ? (
            <div className="space-y-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-12 w-full" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Customer</TableHead>
                    <TableHead>Karat</TableHead>
                    <TableHead>Weight</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ordersData?.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground h-20">
                        No orders yet
                      </TableCell>
                    </TableRow>
                  ) : (
                    ordersData?.map((order) => (
                      <TableRow key={order.id}>
                        <TableCell className="font-medium">{order.customer?.name ?? "—"}</TableCell>
                        <TableCell>{order.karat}</TableCell>
                        <TableCell>{order.weightGrams}g</TableCell>
                        <TableCell>{formatCurrency(order.totalAmount)}</TableCell>
                        <TableCell>
                          {order.dueAmount > 0 ? (
                            <span className="text-destructive font-medium">
                              {formatCurrency(order.dueAmount)}
                            </span>
                          ) : (
                            <span className="text-green-600">Paid</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge variant={statusColors[order.status] as "default"}>
                            {order.status}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-muted-foreground text-sm">
                          {formatDate(order.orderDate)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
