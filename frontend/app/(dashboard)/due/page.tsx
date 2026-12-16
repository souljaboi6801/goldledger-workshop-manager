"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare, Loader2, AlertCircle, SendHorizonal } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import { formatCurrency, formatDate } from "@/lib/utils";
import { Card, CardContent } from "@/components/ui/card";
import type { Order } from "@/types";
import { apiFetch } from "@/lib/api";
import { useBulkAlert } from "@/components/bulk-alert";
import { sendAlert } from "@/lib/whatsapp-result";

type DueEntry = {
  customerId: string;
  customerName: string;
  phone: string;
  totalDue: number;
  orderCount: number;
  lastOrder: Date;
};

export default function DuePage() {
  const [sendingAlert, setSendingAlert] = useState<string | null>(null);
  const bulkAlert = useBulkAlert();

  const { data: dueOrders, isLoading } = useQuery({
    queryKey: ["orders-due"],
    queryFn: async () => {
      const res = await apiFetch("/orders?status=due&pageSize=500");
      return (await res.json()).data as Order[];
    },
  });

  const dueByCustomer: DueEntry[] = Object.values(
    (dueOrders ?? []).reduce<Record<string, DueEntry>>((acc, order) => {
      const key = order.customerId;
      if (!acc[key]) {
        acc[key] = {
          customerId: key,
          customerName: order.customer?.name ?? "Unknown",
          phone: order.customer?.phone ?? "",
          totalDue: 0,
          orderCount: 0,
          lastOrder: new Date(order.orderDate),
        };
      }
      acc[key].totalDue += order.dueAmount;
      acc[key].orderCount++;
      const orderDate = new Date(order.orderDate);
      if (orderDate > acc[key].lastOrder) acc[key].lastOrder = orderDate;
      return acc;
    }, {})
  );

  const totalDueAmount = dueByCustomer.reduce((s, d) => s + d.totalDue, 0);

  const remind = async (entry: DueEntry) => {
    setSendingAlert(entry.customerId);
    try {
      const { skipped } = await sendAlert<{ skipped?: boolean }>({ customerId: entry.customerId });
      if (skipped) toast.error(`${entry.customerName} has no phone number on file`);
      else toast.success(`Alert sent to ${entry.customerName}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSendingAlert(null);
    }
  };

  const columns: ColumnDef<DueEntry>[] = [
    { accessorKey: "customerName", header: "Customer" },
    { accessorKey: "phone", header: "Phone" },
    { accessorKey: "orderCount", header: "Orders" },
    {
      accessorKey: "totalDue",
      header: "Total Due",
      cell: ({ row }) => (
        <span className="text-destructive font-bold text-base">{formatCurrency(row.original.totalDue)}</span>
      ),
    },
    {
      accessorKey: "lastOrder",
      header: "Last Order",
      cell: ({ row }) => formatDate(row.original.lastOrder),
    },
    {
      id: "actions",
      cell: ({ row }) => (
        <Button
          size="sm"
          className="bg-green-600 hover:bg-green-700 text-white gap-2"
          onClick={() => remind(row.original)}
          disabled={sendingAlert === row.original.customerId}
        >
          {sendingAlert === row.original.customerId ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <MessageSquare className="h-4 w-4" />
          )}
          WhatsApp
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <AlertCircle className="h-6 w-6 text-destructive" /> Due Customers
          </h2>
          <p className="text-muted-foreground text-sm mt-1">
            {dueByCustomer.length} customer{dueByCustomer.length !== 1 ? "s" : ""} with pending dues
          </p>
        </div>
        <Button
          onClick={bulkAlert.openPreview}
          disabled={bulkAlert.busy || dueByCustomer.length === 0}
          className="bg-green-600 hover:bg-green-700 text-white gap-2"
        >
          {bulkAlert.busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizonal className="h-4 w-4" />}
          Send All Reminders
        </Button>
      </div>

      {totalDueAmount > 0 && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground">Total Outstanding</p>
            <p className="text-3xl font-bold text-destructive">{formatCurrency(totalDueAmount)}</p>
          </CardContent>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={dueByCustomer}
        searchKey="customerName"
        searchPlaceholder="Search customers..."
        isLoading={isLoading}
      />

      {bulkAlert.dialog}
    </div>
  );
}
