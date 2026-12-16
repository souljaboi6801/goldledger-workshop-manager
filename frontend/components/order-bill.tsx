"use client";

/**
 * Single reusable bill template used everywhere a bill is shown or printed:
 * Order History, every Reports status tab, and the Customer/Employee drill-downs.
 * Renders EVERY field from the Receiving form (plus completed/delivery extras).
 */

import { formatMeasuredWeight } from "@/lib/weightCalc";
import { dueTone } from "@/components/screen-parts";
import { billDue, describeDue, dueTimeline, getOrderCurrentDue } from "@/lib/order-due";
import { cn } from "@/lib/utils";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

export interface BillOrder {
  id?: string;
  tokenNo: number;
  billNo: string;
  recDate?: string | null;
  status: string;
  phoneOrder?: boolean;
  fineness?: number | null;
  touchType?: string | null;
  touchValue?: number | null;
  customPurity?: number | null;
  weight?: number | null;
  length?: string | null;
  lengthUnit?: string | null;
  clip?: string | null;
  seal?: string | null;
  finalWeight?: number | null;
  balance?: number | null;
  orderBalance?: number | null;
  originalBalance?: number | null;
  wastage?: number | null;
  makingCharges?: number | null;
  finishedWeight?: number | null;
  totalWeight?: number | null;
  givenWeight?: number | null;
  goldReturnedImmediately?: boolean;
  expectedDelivery?: string | null;
  deliveredAt?: string | null;
  remarks?: string | null;
  weightRemarks?: string | null;
  model?: { name: string } | null;
  employee?: { name: string } | null;
  customer?: { name: string; phone?: string | null; city?: string | null; customerCode?: string | null; totalDue?: number | null } | null;
  duePayments?: { amountPaid: number; balanceDue: number; paidAt: string; notes: string | null }[];
}

function fmtDate(d?: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}
function fmtTime(d?: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  if (isNaN(dt.getTime())) return "—";
  return dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false });
}
function g(v?: number | null): string {
  return `${(v ?? 0).toFixed(3)} g`;
}
/* the touch/fineness-derived measured weight — 3rd decimal always 0 (floor, not round) */
function gMeasured(v?: number | null): string {
  return `${formatMeasuredWeight(v ?? 0)} g`;
}

/** A part of the bill. A line above it keeps the parts easy to find on paper. */
function Part({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-4 break-inside-avoid border-t pt-3 print:mt-2.5 print:pt-2">
      <h3 className="mb-2 text-base font-semibold text-primary print:mb-1 print:text-sm">{title}</h3>
      {children}
    </section>
  );
}

/** Facts side by side: as many in a row as fit. */
function Facts({ children }: { children: React.ReactNode }) {
  return <dl className="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))] gap-x-5 gap-y-2.5 print:gap-y-1.5">{children}</dl>;
}

function Row({ label, value, className, wide = false }: {
  label: string; value: React.ReactNode; className?: string; wide?: boolean | "two";
}) {
  return (
    <div className={cn("min-w-0", wide && (wide === "two" ? "col-span-2" : "col-span-full"))}>
      <dt className="text-[13px] text-muted-foreground print:leading-tight">{label}</dt>
      <dd className={cn("break-words text-[15px] font-medium tabular-nums print:leading-tight", className)}>{value}</dd>
    </div>
  );
}

/** An amount the customer looks for: the figure is large, the note under it says what it means. */
function Amount({ label, value, note, tone }: { label: string; value: React.ReactNode; note?: React.ReactNode; tone: string }) {
  return (
    <div className="mt-3 flex flex-wrap items-baseline justify-between gap-x-4 border-t pt-2 print:mt-1.5 print:pt-1.5">
      <span className="text-[15px] font-semibold">{label}</span>
      <span className={cn("text-lg font-semibold tabular-nums", tone)}>{value}</span>
      {note && <p className="w-full text-right text-[13px] text-muted-foreground">{note}</p>}
    </div>
  );
}

function touchTypeLabel(o: BillOrder): string {
  if (o.touchType === "full") return "Full Touch";
  if (o.touchType === "purity") return `Custom Purity${o.customPurity ? ` (${o.customPurity}%)` : ""}`;
  return "Half Touch";
}

const th = "whitespace-nowrap px-1.5 py-1.5 text-left text-[13px] print:py-1 font-medium text-muted-foreground first:pl-0 last:pr-0";
const td = "px-1.5 py-1.5 text-sm print:py-1 first:pl-0 last:pr-0";
const num = "text-right tabular-nums";

/** Always black on white, like paper, also in dark mode (see .paper in globals.css). */
export function OrderBill({ items }: { items: BillOrder[] }) {
  if (!items || items.length === 0) return null;
  // Sort by id ASC so the "primary" record is deterministic and matches the
  // complete-batch save logic (which writes the consolidated completion figures to
  // the lowest-id row of the group). Callers may pass items in any order.
  const sorted = [...items].sort((a, b) => {
    const ai = a.id ?? "", bi = b.id ?? "";
    return ai < bi ? -1 : ai > bi ? 1 : 0;
  });
  // Shared/consolidated fields live on the primary (lowest-id) row of the group —
  // secondary rows store 0 for completion figures by design.
  const first = sorted[0];
  const phone = !!first.phoneOrder;
  const bal = first.balance ?? first.orderBalance ?? 0;
  const statusLabel = first.status.charAt(0).toUpperCase() + first.status.slice(1);
  const isDelivered = first.status === "delivered" || first.givenWeight != null;
  // Bill-level completion: the due/balance figures are only meaningful once EVERY item in
  // the bill is completed/delivered (due is deferred until the last batch). While items
  // remain, show a progress note instead of a misleading "settled".
  const DONE = ["completed", "delivered"];
  const completedItems = sorted.filter((it) => DONE.includes(it.status));
  const allItemsComplete = sorted.length > 0 && completedItems.length === sorted.length;
  const pendingItems = sorted.filter((it) => !DONE.includes(it.status));
  // Per-item employee: only show the single Delivery-area line when all items share one
  // employee; otherwise the per-item table column below is authoritative.
  const employeeNames = sorted.map((it) => it.employee?.name ?? null);
  const allSameEmployee = employeeNames.every((n) => n === employeeNames[0]);
  /* measurement value: dash for phone orders */
  const m = (v: React.ReactNode) => (phone ? "—" : v);
  const itemsTotalFinal = sorted.reduce((s, it) => s + (it.finalWeight ?? 0), 0);
  const anyRemarks = sorted.some((it) => (it.remarks ?? "").trim());

  /* ── Settlement state for THIS bill ───────────────────────────────────
     The bill must reflect whether the order's balance has been resolved,
     not freeze the original (possibly negative) figure forever. Two settlement
     paths: (A) gold returned on the spot at delivery (goldReturnedImmediately),
     (B) payments linked to this order via relatedOrderId. */
  const rawOrderBalance = first.orderBalance ?? 0;
  const orderPayments = dueTimeline(first).steps;
  // The same rule as the Due tab and the Due report. Do not calculate it here again.
  const { remaining: remainingForThisOrder, settled: isSettled, returned } = getOrderCurrentDue(items);
  const dueNow = billDue(items);
  const hasOrderPayments = orderPayments.length > 0;
  const tone = (due: number) => (describeDue(due).side === "clear" ? "text-primary" : dueTone(due));

  return (
    <div className="paper bg-background p-5 text-foreground print:p-0 print:leading-tight print:[zoom:0.94]">
      <header className="text-center">
        <div className="text-[22px] font-semibold leading-tight text-primary">{SHOP_NAME}</div>
        <div className="text-sm text-muted-foreground">Gold Jewellery</div>
      </header>

      <div className="mt-3 border-t pt-3 print:mt-2 print:pt-2">
        <Facts>
          <Row label="Token" value={String(first.tokenNo).padStart(3, "0")} className="font-semibold" />
          <Row label="Bill" value={first.billNo} className="font-semibold" />
          <Row label="Date" value={fmtDate(first.recDate)} />
          <Row label="Time" value={fmtTime(first.recDate)} />
        </Facts>
      </div>

      <Part title="Customer Details">
        <Facts>
          <Row wide="two" label="Name" value={`${first.customer?.name ?? "—"}${first.customer?.customerCode ? ` (ID: ${first.customer.customerCode})` : ""}`} />
          <Row label="Phone" value={first.customer?.phone || "—"} />
          <Row label="Area" value={first.customer?.city || "—"} />
        </Facts>
      </Part>

      <Part title="Measurements (shared across all items)">
        <Facts>
          <Row label="Fineness" value={m((first.fineness ?? 0).toFixed(3))} />
          <Row label="Touch Type" value={m(touchTypeLabel(first))} />
          <Row label="Touch Value" value={m((first.touchValue ?? 0).toFixed(3))} />
          <Row label="Weight (Original)" value={m(gMeasured(first.weight))} className="font-semibold" />
          <Row label="Phone Order" value={phone ? "Yes" : "No"} />
          <Row label="Previous Due" value={g(bal)} className={cn("font-semibold", tone(bal))} />
          {first.weightRemarks?.trim() && <Row wide label="Weight Remarks" value={first.weightRemarks} />}
        </Facts>
      </Part>

      <Part title={`Items (${items.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-input">
                <th className={th}>#</th>
                <th className={th}>Model</th>
                <th className={th}>Length</th>
                <th className={th}>Clip</th>
                <th className={th}>Seal</th>
                <th className={cn(th, "text-right")}>Final Wt</th>
                <th className={cn(th, "text-right")}>Making</th>
                <th className={th}>Employee</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((it, i) => (
                <tr key={i} className="border-b">
                  <td className={td}>{i + 1}</td>
                  <td className={td}>{it.model?.name ?? "—"}</td>
                  <td className={td}>{it.length ? `${it.length} ${it.lengthUnit ?? ""}`.trim() : "—"}</td>
                  <td className={td}>{it.clip || "—"}</td>
                  <td className={td}>{it.seal || "—"}</td>
                  <td className={cn(td, num, "whitespace-nowrap")}>{g(it.finalWeight)}</td>
                  <td className={cn(td, num)}>{`₹${(it.makingCharges ?? 0).toLocaleString("en-IN")}`}</td>
                  <td className={td}>{it.employee?.name ?? "—"}</td>
                </tr>
              ))}
              <tr className="font-semibold">
                <td className={td} colSpan={5}>Total</td>
                <td className={cn(td, num, "whitespace-nowrap")}>{g(itemsTotalFinal)}</td>
                <td colSpan={2} />
              </tr>
            </tbody>
          </table>
        </div>
        {anyRemarks && (
          <div className="mt-2 text-sm">
            <p className="font-semibold text-primary">Remarks</p>
            {sorted.map((it, i) => (it.remarks ?? "").trim() ? (
              <p key={i}>
                <strong className="font-semibold">#{i + 1} {it.model?.name ?? "Item"}</strong> — Remarks: {it.remarks}
              </p>
            ) : null)}
          </div>
        )}
      </Part>

      {/* Partial bill — items still pending: show progress, NEVER a due/settled figure
          (due is deferred until the whole bill is finished). */}
      {!allItemsComplete && completedItems.length > 0 && (
        <Part title="Completion Status">
          <Facts>
            <Row wide label="Progress" value={`${completedItems.length} of ${sorted.length} items completed`} />
            <Row wide label="Remaining" value={pendingItems.map((it) => it.model?.name ?? "Item").join(", ")} />
          </Facts>
          <p className="mt-2 text-sm text-muted-foreground">Due will be calculated once all items are finished.</p>
        </Part>
      )}

      {allItemsComplete && (() => {
        // Bill-level completion figures = SUM across every item in the bill (multi-item
        // bills store per-item finishedWeight/wastage; summing is correct whether the
        // values sit on the primary only or are spread across items).
        const sumFinished = sorted.reduce((s, it) => s + (it.finishedWeight ?? 0), 0);
        const sumWastage = sorted.reduce((s, it) => s + (it.wastage ?? 0), 0);
        const totalW = sumFinished + sumWastage;
        const currentDue = totalW - (first.weight ?? 0);
        const helper = dueNow.side === "clear" ? "Fully balanced" : `${dueNow.label} this amount from this order`;
        // Total Due = Previous Due + this order's REMAINING contribution
        // (0 if returned/settled), so it reflects the live running balance.
        const totalDue = bal + remainingForThisOrder;
        const tdSettled = Math.abs(totalDue) < 0.001;
        return (
          <Part title="Completion">
            <Facts>
              <Row label="Finished Weight" value={g(sumFinished)} />
              <Row label="Wastage" value={g(sumWastage)} />
              <Row label="Total Weight" value={g(totalW)} className="font-semibold" />
            </Facts>

            {/* Current Due — reflects settlement state, not the frozen raw figure */}
            {returned ? (
              <Amount label="Current Due" tone="text-primary" value={`✓ Returned (was ${Math.abs(currentDue).toFixed(3)}g)`}
                note="Excess gold given back to customer at delivery" />
            ) : isSettled && hasOrderPayments ? (
              <Amount label="Current Due" tone="text-primary" value="✓ Settled (0.000g)" note={`was ${g(currentDue)}, fully resolved`} />
            ) : (
              <Amount label="Current Due" tone={tone(remainingForThisOrder)} value={g(remainingForThisOrder)}
                note={hasOrderPayments ? `${helper} (originally ${g(currentDue)})` : helper} />
            )}
            <Amount label="Total Due" tone={tdSettled ? "text-primary" : dueTone(totalDue)}
              value={tdSettled ? "✓ 0.000 g — Fully Settled" : g(totalDue)}
              note={tdSettled ? null : totalDue > 0
                ? "Customer's total outstanding due after this order"
                : "Shop's total outstanding due to customer after this order"} />
          </Part>
        );
      })()}

      {(isDelivered || first.expectedDelivery) && (
        <Part title="Delivery">
          <Facts>
            {isDelivered && <Row label="Given Weight" value={gMeasured(first.givenWeight ?? first.weight)} />}
            {isDelivered && <Row label="Delivered On" value={fmtDate(first.deliveredAt ?? first.recDate)} />}
            <Row label="Expected Delivery" value={fmtDate(first.expectedDelivery)} />
          </Facts>
        </Part>
      )}

      <div className="mt-4 border-t pt-3 print:mt-2.5 print:pt-2">
        <Facts>
          <Row label="Status" value={`${first.status === "completed" || first.status === "delivered" ? "✓ " : ""}${statusLabel}`} />
          {/* Single employee line only as a fallback when every item shares one employee;
              otherwise the per-item Employee column in the Items table is authoritative. */}
          {allSameEmployee && <Row label="Employee" value={first.employee?.name ?? "—"} />}
        </Facts>
      </div>

      {/* Settlement status — reflects the LIVE resolution state of this order's balance
          (gold returned at delivery, or payments linked via relatedOrderId), instead of
          freezing the original (possibly negative) figure. */}
      {allItemsComplete && (returned || hasOrderPayments || Math.abs(rawOrderBalance) > 0.0005) && (
        <Part title="Settlement Status">
          <div className={cn("rounded-md border border-current px-4 py-2.5 text-sm", returned || isSettled ? "text-primary" : dueTone(remainingForThisOrder))}>
            {returned ? (
              <>
                <p className="font-semibold">✓ Excess gold returned to customer at delivery</p>
                <p>{fmtDate(first.deliveredAt ?? first.recDate)} — was {Math.abs(rawOrderBalance).toFixed(3)}g</p>
              </>
            ) : hasOrderPayments ? (
              <>
                <p className="font-semibold">{isSettled ? "✓ Payment History:" : "Payment History:"}</p>
                {orderPayments.map((p, i) => (
                  <p key={i}>{fmtDate(p.paidAt)} — {p.byShop ? "Returned by shop" : "Paid"} {p.amountPaid.toFixed(3)}g</p>
                ))}
                <p className="font-semibold">{isSettled ? "Fully Settled" : `${dueNow.label} ${dueNow.grams}g`}</p>
              </>
            ) : (
              <p className="font-semibold">⚠ Pending — {dueNow.label} {dueNow.grams}g</p>
            )}
          </div>
        </Part>
      )}

      {/* The due of THIS bill after each payment. (A payment's stored balanceDue is the
          customer's total over all bills, which is a different figure.) */}
      {hasOrderPayments && (
        <Part title="Payment History For This Order">
          <table className="w-full border-collapse">
            <thead>
              <tr className="border-b border-input">
                <th className={th}>Date</th>
                <th className={cn(th, "text-right")}>Amount</th>
                <th className={cn(th, "text-right")}>Remaining</th>
              </tr>
            </thead>
            <tbody>
              {orderPayments.map((p, i) => {
                const after = describeDue(p.due);
                return (
                  <tr key={i} className="border-b last:border-b-0">
                    <td className={td}>{fmtDate(p.paidAt)}</td>
                    <td className={cn(td, num, "font-medium")}>{p.byShop ? "Returned" : "Paid"} {p.amountPaid.toFixed(3)}g</td>
                    <td className={cn(td, num, "font-medium", tone(p.due))}>
                      {after.grams}g {after.side === "clear" ? "✓ " : ""}{after.label}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Part>
      )}

      <p className="mt-4 border-t pt-3 text-center print:mt-2.5 print:pt-2 text-sm text-muted-foreground">Thank you!</p>
    </div>
  );
}
