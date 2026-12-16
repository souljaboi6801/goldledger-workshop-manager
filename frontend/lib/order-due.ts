import type { BillOrder } from "@/components/order-bill";

/** Settled when the due is under 0.001 g. The tiny allowance is for float noise in 0.001. */
const isSettled = (due: number) => Math.abs(due) < 0.001 - 1e-9;

export type DueSide = "customer" | "shop" | "clear";

/**
 * How a due is shown, everywhere: grams without a sign, plus who owes. Never show the grams
 * alone: without the direction, "19.810g" reads as the opposite half of the time.
 */
export function describeDue(due: number): { grams: string; side: DueSide; label: string } {
  if (isSettled(due)) return { grams: "0.000", side: "clear", label: "Cleared" };
  const grams = Math.abs(due).toFixed(3);
  return due > 0
    ? { grams, side: "customer", label: "Customer owes" }
    : { grams, side: "shop", label: "Shop owes" };
}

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
  const settled = returned || isSettled(remaining);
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

/** A bill's current due, ready to show. */
export function billDue(items: BillOrder[]) {
  return describeDue(getOrderCurrentDue(items).remaining);
}

/**
 * The "Previous Due" and "Total Due" of a bill: the customer's real total today, split into this
 * bill and everything else. null while the customer is not loaded.
 */
export function customerTotals(items: BillOrder[]): { previous: number; total: number } | null {
  const total = items.find((it) => it.customer)?.customer?.totalDue;
  if (total == null) return null;
  const clean = (due: number) => (isSettled(due) ? 0 : due);
  return { previous: clean(total - getOrderCurrentDue(items).remaining), total: clean(total) };
}

/**
 * The due of ONE bill after each of its payments (`order` is the primary row). It can pass
 * zero: a customer who brings too much gold is then owed the rest by the shop.
 */
export function dueTimeline(order: BillOrder) {
  const original = order.originalBalance ?? order.orderBalance ?? 0;
  const payments = [...(order.duePayments ?? [])].sort(
    (a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime()
  );
  let due = original;
  const steps = payments.map((p) => {
    const change = original > 0 ? -p.amountPaid : p.amountPaid;
    due += change;
    // byShop: the shop handed gold back. Otherwise the customer brought it. A return on an
    // overpaid bill is stored as a negative payment.
    return { paidAt: p.paidAt, amountPaid: Math.abs(p.amountPaid), due, byShop: change > 0 };
  });
  return { original, steps, returnedAtDelivery: !!order.goldReturnedImmediately };
}

/**
 * Checks the payment form. `bill` is the due of the picked bill, if one is picked.
 * The same limit is enforced by the server (record_payment in services/bills.py).
 */
export function checkPayment({ totalDue, bill, amount }: { totalDue: number; bill?: number; amount: number }): {
  returning: boolean; newDue: number; problem: string | null; warning: string | null;
} {
  const owed = bill ?? totalDue;
  if (owed >= 0 || isSettled(owed)) {
    const extra = bill === undefined ? 0 : amount - bill;
    return {
      returning: false,
      newDue: totalDue - amount,
      problem: null,
      warning: extra > 0.0005
        ? `${extra.toFixed(3)} g more than the customer owes on this bill. The shop will owe it back.`
        : null,
    };
  }
  let limit = -owed;
  let where = bill === undefined ? "" : " on this bill";
  if (totalDue < 0 && !isSettled(totalDue) && -totalDue <= limit) {
    limit = -totalDue;
    where = "";
  }
  return {
    returning: true,
    newDue: totalDue + amount,
    problem: amount > limit + 0.0005 ? `You can't return more than ${limit.toFixed(3)} g${where}` : null,
    warning: null,
  };
}
