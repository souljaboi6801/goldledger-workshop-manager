"use client";

/**
 * Single reusable bill template used everywhere a bill is shown or printed:
 * Order History, every Reports status tab, and the Customer/Employee drill-downs.
 * Renders EVERY field from the Receiving form (plus completed/delivery extras).
 */

import { formatMeasuredWeight } from "@/lib/weightCalc";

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

const labelStyle: React.CSSProperties = { color: "#64748b", fontSize: "12px" };
const valueStyle: React.CSSProperties = { color: "#0f172a", fontSize: "12px", fontWeight: 600, textAlign: "right" };
const sectionStyle: React.CSSProperties = {
  margin: "0 0 6px 0", fontSize: "11px", fontWeight: 700,
  letterSpacing: "0.08em", color: "#1e3a5f", textTransform: "uppercase",
};

function Row({ label, value, color, weight }: { label: string; value: React.ReactNode; color?: string; weight?: number }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "2px 0" }}>
      <span style={labelStyle}>{label}</span>
      <span style={{ ...valueStyle, color: color ?? "#0f172a", fontWeight: weight ?? 600 }}>{value}</span>
    </div>
  );
}

const Divider = () => <div style={{ borderTop: "1px dashed #e2e8f0", margin: "12px 0" }} />;

function touchTypeLabel(o: BillOrder): string {
  if (o.touchType === "full") return "Full Touch";
  if (o.touchType === "purity") return `Custom Purity${o.customPurity ? ` (${o.customPurity}%)` : ""}`;
  return "Half Touch";
}

/* small table cell styles for the consolidated ITEMS section */
const itTh: React.CSSProperties = { textAlign: "left", padding: "3px 5px", fontSize: "10.5px", color: "#64748b", borderBottom: "1px solid #cbd5e1", whiteSpace: "nowrap" };
const itTd: React.CSSProperties = { padding: "3px 5px", fontSize: "11px", color: "#334155", borderBottom: "1px solid #eef2f7" };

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
  const balColor = bal > 0 ? "#dc2626" : bal < 0 ? "#2563aa" : "#16a34a";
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
  const orderPayments = [...(first.duePayments ?? [])].sort(
    (a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime()
  );
  const totalPaidForThisOrder = orderPayments.reduce((s, p) => s + p.amountPaid, 0);
  const returned = !!first.goldReturnedImmediately;
  // Payments always reduce the magnitude of the balance toward zero, in either direction.
  const remainingForThisOrder = returned
    ? 0
    : rawOrderBalance - (rawOrderBalance > 0 ? totalPaidForThisOrder : -totalPaidForThisOrder);
  const isSettled = returned || Math.abs(remainingForThisOrder) < 0.001;
  const hasOrderPayments = orderPayments.length > 0;

  return (
    <div style={{ fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", background: "#fff", padding: "20px", color: "#0f172a" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ fontSize: "18px", fontWeight: 700, color: "#1e3a5f", letterSpacing: "0.04em" }}>{SHOP_NAME}</div>
        <div style={{ fontSize: "12px", color: "#64748b" }}>Gold Jewellery</div>
      </div>

      <Divider />
      <Row label="Token" value={String(first.tokenNo).padStart(3, "0")} />
      <Row label="Bill" value={first.billNo} />
      <Row label="Date" value={fmtDate(first.recDate)} />
      <Row label="Time" value={fmtTime(first.recDate)} />

      <Divider />
      <p style={sectionStyle}>Customer Details</p>
      <Row label="Name" value={`${first.customer?.name ?? "—"}${first.customer?.customerCode ? ` (ID: ${first.customer.customerCode})` : ""}`} />
      <Row label="Phone" value={first.customer?.phone || "—"} />
      <Row label="Area" value={first.customer?.city || "—"} />

      <Divider />
      <p style={sectionStyle}>Measurements (shared across all items)</p>
      <Row label="Fineness" value={m((first.fineness ?? 0).toFixed(3))} />
      <Row label="Touch Type" value={m(touchTypeLabel(first))} />
      <Row label="Touch Value" value={m((first.touchValue ?? 0).toFixed(3))} />
      <Row label="Weight (Original)" value={m(gMeasured(first.weight))} />
      <Row label="Phone Order" value={phone ? "Yes" : "No"} />
      <Row label="Previous Due" value={g(bal)} color={balColor} weight={700} />
      {first.weightRemarks?.trim() && <Row label="Weight Remarks" value={first.weightRemarks} />}

      <Divider />
      <p style={sectionStyle}>Items ({items.length})</p>
      <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "2px" }}>
        <thead>
          <tr>
            <th style={itTh}>#</th>
            <th style={itTh}>Model</th>
            <th style={itTh}>Length</th>
            <th style={itTh}>Clip</th>
            <th style={itTh}>Seal</th>
            <th style={{ ...itTh, textAlign: "right" }}>Final Wt</th>
            <th style={{ ...itTh, textAlign: "right" }}>Making</th>
            <th style={itTh}>Employee</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((it, i) => (
            <tr key={i}>
              <td style={itTd}>{i + 1}</td>
              <td style={itTd}>{it.model?.name ?? "—"}</td>
              <td style={itTd}>{it.length ? `${it.length} ${it.lengthUnit ?? ""}`.trim() : "—"}</td>
              <td style={itTd}>{it.clip || "—"}</td>
              <td style={itTd}>{it.seal || "—"}</td>
              <td style={{ ...itTd, textAlign: "right" }}>{g(it.finalWeight)}</td>
              <td style={{ ...itTd, textAlign: "right" }}>{`₹${(it.makingCharges ?? 0).toLocaleString("en-IN")}`}</td>
              <td style={itTd}>{it.employee?.name ?? "—"}</td>
            </tr>
          ))}
          <tr>
            <td style={{ ...itTd, fontWeight: 700, borderBottom: "none" }} colSpan={5}>Total</td>
            <td style={{ ...itTd, textAlign: "right", fontWeight: 700, borderBottom: "none" }}>{g(itemsTotalFinal)}</td>
            <td style={{ ...itTd, borderBottom: "none" }} colSpan={2} />
          </tr>
        </tbody>
      </table>
      {anyRemarks && (
        <div style={{ marginTop: "6px" }}>
          <p style={{ ...sectionStyle, margin: "0 0 2px 0" }}>Remarks</p>
          {sorted.map((it, i) => (it.remarks ?? "").trim() ? (
            <p key={i} style={{ ...labelStyle, fontSize: "11px", margin: "2px 0 0 0" }}>
              <strong>#{i + 1} {it.model?.name ?? "Item"}</strong> — Remarks: {it.remarks}
            </p>
          ) : null)}
        </div>
      )}

      {/* Partial bill — items still pending: show progress, NEVER a due/settled figure
          (due is deferred until the whole bill is finished). */}
      {!allItemsComplete && completedItems.length > 0 && (
        <>
          <Divider />
          <p style={sectionStyle}>Completion Status</p>
          <Row label="Progress" value={`${completedItems.length} of ${sorted.length} items completed`} />
          <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "2px 0" }}>
            <span style={labelStyle}>Remaining</span>
            <span style={{ ...valueStyle, color: "#b45309", fontWeight: 600 }}>
              {pendingItems.map((it) => it.model?.name ?? "Item").join(", ")}
            </span>
          </div>
          <p style={{ ...labelStyle, color: "#94a3b8", fontSize: "11px", textAlign: "right", margin: "2px 0 0 0" }}>
            Due will be calculated once all items are finished.
          </p>
        </>
      )}

      {allItemsComplete && (() => {
        // Bill-level completion figures = SUM across every item in the bill (multi-item
        // bills store per-item finishedWeight/wastage; summing is correct whether the
        // values sit on the primary only or are spread across items).
        const sumFinished = sorted.reduce((s, it) => s + (it.finishedWeight ?? 0), 0);
        const sumWastage = sorted.reduce((s, it) => s + (it.wastage ?? 0), 0);
        const totalW = sumFinished + sumWastage;
        const currentDue = totalW - (first.weight ?? 0);
        const rawAbs = Math.abs(currentDue);
        const remAbs = Math.abs(remainingForThisOrder);
        const partiallyPaid = !isSettled && hasOrderPayments && remAbs < rawAbs - 0.0005;
        // Color for the live (remaining) figure when still outstanding.
        const cdColor = remainingForThisOrder > 0.0005 ? "#dc2626" : remainingForThisOrder < -0.0005 ? "#2563aa" : "#16a34a";
        const cdHelper = remainingForThisOrder > 0.0005
          ? "Customer owes this amount from this order"
          : remainingForThisOrder < -0.0005
          ? "Shop owes this amount from this order"
          : "Fully balanced";
        return (
          <>
            <Divider />
            <p style={sectionStyle}>Completion</p>
            <Row label="Finished Weight" value={g(sumFinished)} />
            <Row label="Wastage" value={g(sumWastage)} />
            <Row label="Total Weight" value={g(totalW)} />

            {/* Current Due — reflects settlement state, not the frozen raw figure */}
            {returned ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "2px 0" }}>
                  <span style={labelStyle}>Current Due</span>
                  <span style={{ ...valueStyle, color: "#16a34a", fontWeight: 700 }}>
                    ✓ Returned (was {rawAbs.toFixed(3)}g)
                  </span>
                </div>
                <p style={{ ...labelStyle, color: "#16a34a", fontSize: "11px", textAlign: "right", margin: "2px 0 0 0" }}>
                  Excess gold given back to customer at delivery
                </p>
              </>
            ) : isSettled && hasOrderPayments ? (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "2px 0" }}>
                  <span style={labelStyle}>Current Due</span>
                  <span style={{ ...valueStyle, color: "#16a34a", fontWeight: 700 }}>✓ Settled (0.000g)</span>
                </div>
                <p style={{ ...labelStyle, color: "#94a3b8", fontSize: "11px", textAlign: "right", margin: "2px 0 0 0" }}>
                  was {g(currentDue)}, fully resolved
                </p>
              </>
            ) : partiallyPaid ? (
              <>
                <Row label="Current Due" value={`${g(remainingForThisOrder)} (partially settled)`} color={cdColor} weight={700} />
                <p style={{ ...labelStyle, color: "#94a3b8", fontSize: "11px", textAlign: "right", margin: "2px 0 0 0" }}>
                  Originally: {g(currentDue)}
                </p>
              </>
            ) : (
              <>
                <Row label="Current Due" value={g(currentDue)} color={cdColor} weight={700} />
                <p style={{ ...labelStyle, color: "#94a3b8", fontSize: "11px", textAlign: "right", margin: "2px 0 0 0" }}>
                  {cdHelper}
                </p>
              </>
            )}

            {(() => {
              // Total Due = Previous Due + this order's REMAINING contribution
              // (0 if returned/settled), so it reflects the live running balance.
              const totalDue = bal + remainingForThisOrder;
              const tdSettled = Math.abs(totalDue) < 0.001;
              const tdColor = tdSettled ? "#16a34a" : totalDue > 0 ? "#dc2626" : "#2563aa";
              const tdHelper = tdSettled
                ? null
                : totalDue > 0
                ? "Customer's total outstanding due after this order"
                : "Shop's total outstanding due to customer after this order";
              return (
                <>
                  <div style={{
                    display: "flex", justifyContent: "space-between", gap: "12px",
                    borderTop: "1px solid #e2e8f0", paddingTop: "8px", marginTop: "6px",
                  }}>
                    <span style={{ ...labelStyle, fontSize: "14px", fontWeight: 700, color: "#475569" }}>Total Due</span>
                    <span style={{ ...valueStyle, fontSize: "14px", fontWeight: 700, color: tdColor }}>
                      {tdSettled ? "✓ 0.000 g — Fully Settled" : g(totalDue)}
                    </span>
                  </div>
                  {tdHelper && (
                    <p style={{ ...labelStyle, color: "#94a3b8", fontSize: "11px", textAlign: "right", margin: "2px 0 0 0" }}>
                      {tdHelper}
                    </p>
                  )}
                </>
              );
            })()}
          </>
        );
      })()}

      {(isDelivered || first.expectedDelivery) && (
        <>
          <Divider />
          <p style={sectionStyle}>Delivery</p>
          {isDelivered && <Row label="Given Weight" value={gMeasured(first.givenWeight ?? first.weight)} />}
          {isDelivered && <Row label="Delivered On" value={fmtDate(first.deliveredAt ?? first.recDate)} />}
          <Row label="Expected Delivery" value={fmtDate(first.expectedDelivery)} />
        </>
      )}

      <Divider />
      <Row label="Status" value={`${first.status === "completed" || first.status === "delivered" ? "✓ " : ""}${statusLabel}`} />
      {/* Single employee line only as a fallback when every item shares one employee;
          otherwise the per-item Employee column in the Items table is authoritative. */}
      {allSameEmployee && <Row label="Employee" value={first.employee?.name ?? "—"} />}

      {/* Settlement status — reflects the LIVE resolution state of this order's balance
          (gold returned at delivery, or payments linked via relatedOrderId), instead of
          freezing the original (possibly negative) figure. */}
      {allItemsComplete && (returned || hasOrderPayments || Math.abs(rawOrderBalance) > 0.0005) && (() => {
        const settledBox: React.CSSProperties = {
          background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: "6px",
          padding: "10px 14px", color: "#16a34a", fontSize: "12px",
        };
        const pendingBox: React.CSSProperties = {
          background: "#eff6ff", border: "1px solid #bfdbfe", borderRadius: "6px",
          padding: "10px 14px", color: "#1e40af", fontSize: "12px",
        };
        let body: React.ReactNode;
        if (returned) {
          body = (
            <div style={settledBox}>
              <p style={{ margin: 0, fontWeight: 700 }}>✓ Excess gold returned to customer at delivery</p>
              <p style={{ margin: "3px 0 0 0", fontSize: "11px" }}>
                {fmtDate(first.deliveredAt ?? first.recDate)} — was {Math.abs(rawOrderBalance).toFixed(3)}g
              </p>
            </div>
          );
        } else if (hasOrderPayments) {
          body = (
            <div style={isSettled ? settledBox : pendingBox}>
              <p style={{ margin: "0 0 4px 0", fontWeight: 700 }}>
                {isSettled ? "✓ Payment History:" : "Payment History:"}
              </p>
              {orderPayments.map((p, i) => (
                <p key={i} style={{ margin: "2px 0 0 0", fontSize: "11px" }}>
                  {fmtDate(p.paidAt)} — Paid {p.amountPaid.toFixed(3)}g
                </p>
              ))}
              <p style={{ margin: "5px 0 0 0", fontWeight: 700 }}>
                {isSettled ? "Fully Settled" : `Remaining ${Math.abs(remainingForThisOrder).toFixed(3)}g`}
              </p>
            </div>
          );
        } else {
          body = (
            <div style={pendingBox}>
              <p style={{ margin: 0, fontWeight: 700 }}>
                ⚠ Pending — {rawOrderBalance < 0
                  ? `Shop owes ${Math.abs(rawOrderBalance).toFixed(3)}g to customer`
                  : `Customer owes ${rawOrderBalance.toFixed(3)}g`}
              </p>
            </div>
          );
        }
        return (
          <>
            <Divider />
            <p style={sectionStyle}>Settlement Status</p>
            {body}
          </>
        );
      })()}

      {/* BUG 3: payment history for THIS order (via relatedOrderId relation).
          "Remaining" now reads each DuePayment's STORED balanceDue (the true running due
          recorded at payment time) instead of recomputing original − cumulative against the
          order's snapshot balance — which falsely showed "0.000 ✓ Cleared" while a balance
          remained. Only a balanceDue at ~0 is marked Cleared. */}
      {first.duePayments && first.duePayments.length > 0 && (() => {
        const sorted = [...first.duePayments].sort((a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime());
        const lastBalance = sorted[sorted.length - 1].balanceDue;
        // Defensive reconciliation: if the latest recorded balance disagrees with the
        // customer's actual current due, the history may be incomplete / unlinked.
        const custDue = first.customer?.totalDue;
        const mismatch = custDue != null && Math.abs(lastBalance - custDue) > 0.0005;
        return (
          <>
            <Divider />
            <p style={sectionStyle}>Payment History For This Order</p>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "11px", marginTop: "4px" }}>
              <thead>
                <tr style={{ borderBottom: "1px solid #cbd5e1", color: "#64748b" }}>
                  <th style={{ textAlign: "left", padding: "3px 4px" }}>Date</th>
                  <th style={{ textAlign: "right", padding: "3px 4px" }}>Amount Paid</th>
                  <th style={{ textAlign: "right", padding: "3px 4px" }}>Remaining</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((p, i) => {
                  const remaining = p.balanceDue;
                  const cleared = Math.abs(remaining) <= 0.0005;
                  return (
                    <tr key={i} style={{ borderBottom: "1px solid #eef2f7" }}>
                      <td style={{ padding: "3px 4px", color: "#334155" }}>{fmtDate(p.paidAt)}</td>
                      <td style={{ padding: "3px 4px", textAlign: "right", color: "#16a34a", fontWeight: 600 }}>{p.amountPaid.toFixed(3)}g</td>
                      <td style={{ padding: "3px 4px", textAlign: "right", color: cleared ? "#16a34a" : "#dc2626", fontWeight: 600 }}>
                        {remaining.toFixed(3)}g{cleared ? " ✓ Cleared" : ""}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {mismatch && (
              <p style={{ color: "#d97706", fontSize: "11px", margin: "6px 0 0 0", fontWeight: 600 }}>
                ⚠ This order has unlinked payment history — check Due tab for accurate balance
              </p>
            )}
          </>
        );
      })()}

      <Divider />
      <p style={{ textAlign: "center", color: "#94a3b8", fontSize: "11px", marginTop: "16px", marginBottom: 0 }}>
        Thank you!
      </p>
    </div>
  );
}

/** Due payment record card (Reports > Due "View"). */
export interface DuePaymentRecord {
  customerName: string;
  customerCode?: string | null;
  paidAt: string;
  previousDue: number;
  amountPaid: number;
  balanceDue: number;
  notes?: string | null;
  relatedToken?: number | null;
}

export function DuePaymentBill({ record }: { record: DuePaymentRecord }) {
  return (
    <div style={{ fontFamily: "ui-monospace, 'SF Mono', Menlo, monospace", background: "#fff", padding: "20px", color: "#0f172a" }}>
      <div style={{ textAlign: "center", fontSize: "16px", fontWeight: 700, color: "#1e3a5f", letterSpacing: "0.04em" }}>
        DUE PAYMENT RECORD
      </div>
      <Divider />
      <Row label="Customer" value={`${record.customerName}${record.customerCode ? ` (ID: ${record.customerCode})` : ""}`} />
      <Row label="Date" value={fmtDate(record.paidAt)} />
      <Divider />
      <Row label="Previous Due" value={g(record.previousDue)} />
      <Row label="Amount Paid" value={g(record.amountPaid)} color="#16a34a" weight={700} />
      <Row label="Balance Due" value={g(record.balanceDue)} color={record.balanceDue > 0 ? "#dc2626" : "#16a34a"} weight={700} />
      <Row label="Notes" value={record.notes || "—"} />
      <Row label="Related Order" value={record.relatedToken ? `Token #${record.relatedToken}` : "—"} />
    </div>
  );
}
