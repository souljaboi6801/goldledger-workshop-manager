import type { BillOrder } from "@/components/order-bill";

/**
 * This order/bill-group's OWN current due, using the SAME settlement logic as the
 * bill's "Current Due" field: read the primary (lowest-id) row's orderBalance, then
 * apply gold-returned-at-delivery and any linked payments. Never sums secondary rows
 * (which store 0 by design — see complete-batch logic).
 */
export function getOrderCurrentDue(items: BillOrder[]): { remaining: number; settled: boolean; returned: boolean } {
  if (!items.length) return { remaining: 0, settled: true, returned: false };
  const sorted = [...items].sort((a, b) => {
    const ai = a.id ?? "", bi = b.id ?? "";
    return ai < bi ? -1 : ai > bi ? 1 : 0;
  });
  const p = sorted[0];
  // Frozen completion anchor (falls back to orderBalance for pre-backfill orders).
  const raw = p.originalBalance ?? p.orderBalance ?? 0;
  const totalPaid = (p.duePayments ?? []).reduce((s, x) => s + x.amountPaid, 0);
  const returned = !!p.goldReturnedImmediately;
  const remaining = returned ? 0 : raw - (raw > 0 ? totalPaid : -totalPaid);
  const settled = returned || Math.abs(remaining) < 0.001;
  return { remaining, settled, returned };
}

/** Short text form of a bill-group's current due for compact table cells / print. */
export function dueText(items: BillOrder[]): string {
  const { remaining, settled } = getOrderCurrentDue(items);
  if (settled) return "✓ Clear";
  return remaining > 0 ? `${remaining.toFixed(3)}g` : `-${Math.abs(remaining).toFixed(3)}g`;
}

/** Per-item touch / purity label for the printed item rows. */
export function touchLabel(item: BillOrder): string {
  if (item.phoneOrder) return "—";
  const v = (item.touchValue ?? 0).toFixed(3);
  if (item.touchType === "half") return `Half Touch: ${v}`;
  if (item.touchType === "full") return `Full Touch: ${v}`;
  if (item.touchType === "purity") return `Purity ${item.customPurity ?? 0}%: ${v}`;
  return "—";
}

/** A customer's overall due (positive = owes shop, negative = shop owes). */
export function customerDueSummary(totalDue?: number | null): string {
  if (totalDue == null) return "—";
  if (totalDue > 0.0005) return `↑ ${totalDue.toFixed(3)}g`;
  if (totalDue < -0.0005) return `↓ ${Math.abs(totalDue).toFixed(3)}g`;
  return "✓ Clear";
}
