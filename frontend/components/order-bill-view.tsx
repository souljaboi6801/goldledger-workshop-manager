"use client";

import { useQuery } from "@tanstack/react-query";
import { OrderBill, type BillOrder } from "@/components/order-bill";
import { apiFetch } from "@/lib/api";

/**
 * Renders an OrderBill for a bill identified by billNo + tokenNo, fetching the COMPLETE
 * set of sibling items (every status) from /orders/bill-group. This matters for
 * partial multi-item bills: list views (history, reports) only carry the completed items,
 * so passing that subset would make OrderBill think the bill is fully done and show a
 * misleading "settled". `fallback` (the already-loaded subset) is shown as placeholder
 * until the full group resolves, so the modal/print never renders empty.
 */
export function OrderBillView({
  billNo, tokenNo, fallback,
}: { billNo: string; tokenNo: number; fallback: BillOrder[] }) {
  const { data } = useQuery({
    queryKey: ["bill-group-full", billNo, tokenNo],
    queryFn: async () => {
      const res = await apiFetch(`/orders/bill-group?billNo=${encodeURIComponent(billNo)}&tokenNo=${tokenNo}`);
      if (!res.ok) return fallback;
      return ((await res.json()).items ?? fallback) as BillOrder[];
    },
    placeholderData: fallback,
  });
  return <OrderBill items={(data && data.length ? data : fallback) as BillOrder[]} />;
}
