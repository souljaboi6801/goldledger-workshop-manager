"use client";

import { formatDate } from "@/lib/utils";
import { dueText, touchLabel, customerDueSummary } from "@/lib/order-due";
import { groupOrdersByBill } from "@/lib/group-orders-by-bill";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import type { BillOrder } from "@/components/order-bill";

type Row = BillOrder & { id: string };

function fmtTime(d?: string | null): string {
  if (!d) return "—";
  const dt = new Date(d);
  return isNaN(dt.getTime()) ? "—" : dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

const pTh: React.CSSProperties = { textAlign: "left", padding: "5px 7px", fontSize: "11px", borderBottom: "2px solid #000", whiteSpace: "nowrap" };
const pTd: React.CSSProperties = { padding: "5px 7px", fontSize: "11px", verticalAlign: "top" };

/** Final weight: real value, or "—" when genuinely not yet entered (never a misleading 0.000). */
function fw(v?: number | null): string {
  return v && v > 0 ? `${v.toFixed(3)}g` : "—";
}

/**
 * One customer block for the printed reports: a header line + a table where each
 * multi-item bill expands to one row PER item (Bill/Token/Date/Status/Due span via
 * rowSpan, shown once), with the first item's row shaded darker.
 */
export function CustomerOrdersPrintSection({
  name, code, phone, totalDue, orders,
}: {
  name: string; code?: string | null; phone?: string | null; totalDue?: number | null; orders: Row[];
}) {
  const groups = groupOrdersByBill(orders);
  return (
    <div className="customer-print-section" style={{ color: "#000", marginBottom: "22px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", borderBottom: "1px solid #000", paddingBottom: "3px" }}>
        <strong style={{ fontSize: "13px" }}>
          {name}{code ? ` · ID ${code}` : ""}
        </strong>
        <span style={{ fontSize: "11px" }}>{phone || "No phone"}</span>
      </div>
      <p style={{ fontSize: "11px", margin: "4px 0 6px 0" }}>
        <strong>Orders:</strong> {groups.length} &nbsp;&nbsp; <strong>Due:</strong> {customerDueSummary(totalDue)}
      </p>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={pTh}>Bill No</th>
            <th style={pTh}>Token</th>
            <th style={pTh}>Date</th>
            <th style={pTh}>Model</th>
            <th style={pTh}>Touch / Purity</th>
            <th style={{ ...pTh, textAlign: "right" }}>Final Wt</th>
            <th style={pTh}>Status</th>
            <th style={{ ...pTh, textAlign: "right" }}>Due</th>
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr><td style={pTd} colSpan={8}>No orders</td></tr>
          ) : (
            groups.map((grp) =>
              grp.items.map((it, itemIndex) => {
                const isFirst = itemIndex === 0;
                const isLast = itemIndex === grp.items.length - 1;
                const rowStyle: React.CSSProperties = {
                  background: isFirst ? "#e2e8f0" : "#f8fafc",
                  borderBottom: isLast ? "2px solid #94a3b8" : "1px solid #e2e8f0",
                };
                return (
                  <tr key={it.id} style={rowStyle}>
                    {isFirst && (
                      <>
                        <td style={{ ...pTd, fontWeight: 700 }} rowSpan={grp.items.length}>{grp.billNo}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{grp.tokenNo}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{formatDate(grp.primary.recDate)}</td>
                      </>
                    )}
                    <td style={pTd}>{it.model?.name ?? "—"}</td>
                    <td style={pTd}>{touchLabel(it)}</td>
                    <td style={{ ...pTd, textAlign: "right" }}>{fw(it.finalWeight)}</td>
                    {isFirst && (
                      <>
                        <td style={{ ...pTd, textTransform: "capitalize" }} rowSpan={grp.items.length}>{grp.primary.status}</td>
                        <td style={{ ...pTd, textAlign: "right", fontWeight: 700 }} rowSpan={grp.items.length}>{dueText(grp.items)}</td>
                      </>
                    )}
                  </tr>
                );
              })
            )
          )}
        </tbody>
      </table>
    </div>
  );
}

/** One employee block for the printed employee reports (orders they worked on). */
export function EmployeeOrdersPrintSection({ name, orders }: { name: string; orders: Row[] }) {
  const groups = groupOrdersByBill(orders);
  const wt = (v?: number | null, phone?: boolean) => (phone || !v ? "—" : `${formatMeasuredWeight(v)}g`);
  return (
    <div className="customer-print-section" style={{ color: "#000", marginBottom: "22px" }}>
      <div style={{ borderBottom: "1px solid #000", paddingBottom: "3px" }}>
        <strong style={{ fontSize: "13px" }}>{name}</strong>
      </div>
      <p style={{ fontSize: "11px", margin: "4px 0 6px 0" }}>
        <strong>Total Orders:</strong> {groups.length}
      </p>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th style={pTh}>Bill No</th>
            <th style={pTh}>Token</th>
            <th style={pTh}>Date</th>
            <th style={pTh}>Order Time</th>
            <th style={pTh}>Customer</th>
            <th style={pTh}>Mobile</th>
            <th style={pTh}>Model</th>
            <th style={{ ...pTh, textAlign: "right" }}>Weight</th>
            <th style={{ ...pTh, textAlign: "right" }}>Final Weight</th>
          </tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr><td style={pTd} colSpan={9}>No orders</td></tr>
          ) : (
            groups.map((grp) =>
              grp.items.map((it, itemIndex) => {
                const isFirst = itemIndex === 0;
                const isLast = itemIndex === grp.items.length - 1;
                const rowStyle: React.CSSProperties = {
                  background: isFirst ? "#e2e8f0" : "#f8fafc",
                  borderBottom: isLast ? "2px solid #94a3b8" : "1px solid #e2e8f0",
                };
                const p = grp.primary;
                return (
                  <tr key={it.id} style={rowStyle}>
                    {isFirst && (
                      <>
                        <td style={{ ...pTd, fontWeight: 700 }} rowSpan={grp.items.length}>{grp.billNo}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{grp.tokenNo}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{formatDate(p.recDate)}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{fmtTime(p.recDate)}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{p.customer?.name ?? "—"}</td>
                        <td style={pTd} rowSpan={grp.items.length}>{p.customer?.phone || "—"}</td>
                      </>
                    )}
                    <td style={pTd}>{it.model?.name ?? "—"}</td>
                    {isFirst && <td style={{ ...pTd, textAlign: "right" }} rowSpan={grp.items.length}>{wt(p.weight, p.phoneOrder)}</td>}
                    <td style={{ ...pTd, textAlign: "right" }}>{fw(it.finalWeight)}</td>
                  </tr>
                );
              })
            )
          )}
        </tbody>
      </table>
    </div>
  );
}
