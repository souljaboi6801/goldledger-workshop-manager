"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { MessageSquare, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DueChart, type DueMonth } from "@/components/due-chart";
import { toast } from "sonner";
import { format } from "date-fns";
import { useBulkAlert } from "@/components/bulk-alert";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { apiFetch, readError } from "@/lib/api";

interface NewOrder {
  id: string; tokenNo: number; recDate: string; weight: number;
  finalWeight: number; orderBalance: number; status: string;
  customer: { name: string; city: string | null; };
  model: { name: string } | null;
}

interface Customer { id: string; name: string; totalDue: number; }

const grams = (v: number) => `${v.toFixed(3)} g`;

function Figure({ title, value, note }: { title: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 sm:block">
      <div className="text-base text-muted-foreground sm:text-[15px] sm:font-medium">{title}</div>
      <div className="text-right sm:text-left">
        <div className="text-xl font-semibold tabular-nums sm:text-[30px] sm:leading-tight">{value}</div>
        {note && <div className="text-sm text-muted-foreground">{note}</div>}
      </div>
    </div>
  );
}

export default function DashboardPage() {
  const qc = useQueryClient();
  const bulkAlert = useBulkAlert();
  const [updatingRate, setUpdatingRate] = useState(false);

  const refreshRateFromMarket = async () => {
    setUpdatingRate(true);
    try {
      const res = await apiFetch("/gold-rate/auto-update", { method: "POST" });
      if (res.ok) {
        await qc.invalidateQueries({ queryKey: ["gold-rates"] });
        toast.success("Rate updated from market");
      } else {
        toast.error(await readError(res));
      }
    } catch {
      toast.error("Failed to update rate");
    } finally {
      setUpdatingRate(false);
    }
  };

  const { data: ordersData, isLoading: ordersLoading } = useQuery({
    queryKey: ["orders-recent"],
    queryFn: async () => {
      const res = await apiFetch("/orders");
      const json = await res.json();
      return (json.data as NewOrder[]).slice(0, 10);
    },
  });

  const { data: customersData, isLoading: customersLoading } = useQuery({
    queryKey: ["customers-count"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=1");
      return (await res.json()).total as number;
    },
  });

  const { data: allCustomers, isLoading: duesLoading } = useQuery({
    queryKey: ["customers-all"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=500");
      return (await res.json()).data as Customer[];
    },
  });

  // FIX 6: split dues into "customers owe shop" (positive) and "shop owes customers" (negative)
  const oweList = (allCustomers ?? []).filter(c => c.totalDue > 0);
  const shopList = (allCustomers ?? []).filter(c => c.totalDue < 0);
  const oweTotal = oweList.reduce((s, c) => s + c.totalDue, 0);
  const shopTotal = shopList.reduce((s, c) => s + Math.abs(c.totalDue), 0);
  const dueCustomersCount = oweList.length;

  const { data: pendingCount, isLoading: pendingLoading } = useQuery({
    queryKey: ["orders-pending-count"],
    queryFn: async () => {
      const res = await apiFetch("/orders?status=pending");
      return ((await res.json()).data as NewOrder[]).length;
    },
  });

  const { data: ratesData, isLoading: ratesLoading } = useQuery({
    queryKey: ["gold-rates"],
    queryFn: async () => {
      const res = await apiFetch("/rates");
      return (await res.json()).data as { karat: string; ratePerGram: number; updatedAt: string }[];
    },
  });

  const { data: dueTrend } = useQuery({
    queryKey: ["dashboard-due-trend"],
    queryFn: async () => {
      const res = await apiFetch(`/dashboard/due-trend?year=${new Date().getFullYear()}`);
      return (await res.json()) as {
        data: DueMonth[];
        totalCustomersOwe: number;
        totalShopOwes: number;
      };
    },
  });

  const latestRate22K = ratesData
    ?.filter(r => r.karat === "22K")
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())[0];

  const status = (order: NewOrder) => (
    <Badge variant={order.status === "rework" ? "destructive" : "secondary"} className="capitalize">
      {order.status}
    </Badge>
  );

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[32px] font-semibold leading-tight">Dashboard</h1>
        {oweList.length > 0 && (
          <Button onClick={bulkAlert.openPreview} disabled={bulkAlert.busy} className="w-full sm:w-auto">
            {bulkAlert.busy ? <Loader2 className="animate-spin" /> : <MessageSquare />}
            Send WhatsApp Alerts
          </Button>
        )}
      </div>

      {/* Gold balance: the two totals, and a bar that compares them */}
      {duesLoading ? (
        <Skeleton className="h-[118px] w-full" />
      ) : (
        <section aria-label="Gold balance">
          <div className="sm:flex sm:justify-between">
            <div>
              <p className="text-[17px] font-medium text-muted-foreground">
                {oweList.length === 1 ? "1 customer owes the shop" : `${oweList.length} customers owe the shop`}
              </p>
              <p className="text-[52px] font-semibold leading-[1.1] tabular-nums text-gold sm:text-[60px]">{grams(oweTotal)}</p>
            </div>
            <div className="mt-1 flex items-baseline justify-between sm:mt-0 sm:block sm:text-right">
              <p className="text-[17px] font-medium text-muted-foreground">
                The shop owes {shopList.length} customer{shopList.length === 1 ? "" : "s"}
              </p>
              <p className="text-2xl font-semibold leading-[1.1] tabular-nums text-sapphire sm:text-[60px]">{grams(shopTotal)}</p>
            </div>
          </div>
          <div aria-hidden className="mt-3 flex h-3.5 gap-[3px]">
            {oweTotal > 0 && <div className="rounded-[2px] bg-gold-fill" style={{ flexGrow: oweTotal, flexBasis: 0 }} />}
            {shopTotal > 0 && <div className="rounded-[2px] bg-sapphire-fill" style={{ flexGrow: shopTotal, flexBasis: 0 }} />}
            {oweTotal + shopTotal === 0 && <div className="flex-1 rounded-[2px] bg-muted" />}
          </div>
        </section>
      )}

      <section aria-label="Today" className="grid gap-3 sm:grid-cols-2 sm:gap-6 lg:grid-cols-4">
        <Figure title="Total Customers" value={customersLoading ? <Skeleton className="h-8 w-16" /> : customersData ?? 0} />
        <Figure title="Due Customers" value={duesLoading ? <Skeleton className="h-8 w-16" /> : dueCustomersCount} note="With pending balance" />
        <Figure title="Pending Orders" value={pendingLoading ? <Skeleton className="h-8 w-16" /> : pendingCount ?? 0} note="Awaiting assignment" />
        <Figure
          title="Today's Rate (22K)"
          value={ratesLoading ? <Skeleton className="h-8 w-16" /> : latestRate22K ? `₹${Math.round(latestRate22K.ratePerGram).toLocaleString("en-IN")}` : "Not set"}
          note={
            <>
              {latestRate22K && <span className="block">per gram, updated {format(new Date(latestRate22K.updatedAt), "d MMM")}</span>}
              <button
                type="button"
                onClick={refreshRateFromMarket}
                disabled={updatingRate}
                className="inline-flex min-h-8 items-center gap-1.5 rounded-sm font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60 dark:text-ring"
              >
                {updatingRate ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
                {updatingRate ? "Updating…" : "Refresh from market"}
              </button>
            </>
          }
        />
      </section>

      <section>
        <h2 className="mb-3 text-xl font-semibold">Monthly due, {new Date().getFullYear()}</h2>
        {dueTrend ? <DueChart data={dueTrend.data} /> : <Skeleton className="h-[260px] w-full" />}
      </section>

      <section>
        <h2 className="mb-3 text-xl font-semibold">Recent Orders</h2>
        {ordersLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
          </div>
        ) : !ordersData?.length ? (
          <p className="text-muted-foreground">No orders yet. Add the first one in Orders, Receiving.</p>
        ) : (
          <>
            {/* Phones: a list, so nothing scrolls sideways */}
            <ul className="divide-y md:hidden">
              {ordersData.map((order) => (
                <li key={order.id} className="flex items-center justify-between gap-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[17px] font-semibold">{order.tokenNo}&ensp;{order.customer.name}</p>
                    <p className="truncate text-[15px] text-muted-foreground">
                      {[order.model?.name, order.customer.city, format(new Date(order.recDate), "dd/MM/yy")].filter(Boolean).join(", ")}
                    </p>
                    {order.orderBalance > 0 && <p className="text-[15px] font-medium text-gold">Balance {grams(order.orderBalance)}</p>}
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-lg font-semibold tabular-nums text-gold">{formatMeasuredWeight(order.weight)} g</p>
                    {status(order)}
                  </div>
                </li>
              ))}
            </ul>

            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Token</TableHead>
                    <TableHead>Customer</TableHead>
                    <TableHead>Area</TableHead>
                    <TableHead>Model</TableHead>
                    <TableHead className="text-right">Weight</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead className="pl-8">Status</TableHead>
                    <TableHead>Date</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ordersData.map((order) => (
                    <TableRow key={order.id}>
                      <TableCell className="font-semibold">{order.tokenNo}</TableCell>
                      <TableCell className="font-medium">{order.customer.name}</TableCell>
                      <TableCell>{order.customer.city ?? "—"}</TableCell>
                      <TableCell>{order.model?.name ?? "—"}</TableCell>
                      <TableCell className="text-right font-semibold tabular-nums text-gold">{formatMeasuredWeight(order.weight)} g</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {order.orderBalance > 0 ? <span className="font-semibold text-gold">{order.orderBalance.toFixed(3)}</span> : "—"}
                      </TableCell>
                      <TableCell className="pl-8">{status(order)}</TableCell>
                      <TableCell className="tabular-nums">{format(new Date(order.recDate), "dd/MM/yy")}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </section>

      {bulkAlert.dialog}
    </div>
  );
}
