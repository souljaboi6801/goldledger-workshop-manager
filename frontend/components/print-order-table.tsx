"use client";

/**
 * Shared print template for the status report tabs (Receiving & Pending, Processing,
 * Completed, Delivery). Same darker-top-row / lighter-sub-row multi-item treatment as
 * the Customer report print, with per-tab column sets. Shared columns (Bill/Token/Date/
 * Customer/Phone/Status/Due/weights) render once per bill group via rowSpan from the
 * primary (lowest-id) record; per-item columns (Model/Touch/Final Wt) render every row.
 */
import { formatDate } from "@/lib/utils";
import { touchLabel, dueText } from "@/lib/order-due";
import { groupOrdersByBill, type OrderGroup } from "@/lib/group-orders-by-bill";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import type { BillOrder } from "@/components/order-bill";

const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";
type Row = BillOrder & { id: string };

export interface PrintCol {
  header: string;
  shared?: boolean;                 // one value per bill group (rowSpan from primary)
  align?: "left" | "right";
  cell: (o: Row, group: OrderGroup<Row>) => React.ReactNode;
}

/* weight that is genuinely not-yet-entered shows "—", never a misleading 0.000 */
const gNum = (v?: number | null) => (v == null ? "—" : `${v.toFixed(3)}g`);
const gZero = (v?: number | null) => (v && v > 0 ? `${v.toFixed(3)}g` : "—");
/* the touch/fineness-derived measured weight — 3rd decimal always 0 (floor, not round) */
const gMeasured = (v?: number | null) => (v && v > 0 ? `${formatMeasuredWeight(v)}g` : "—");
const custName = (o: Row) => `${o.customer?.name ?? "—"}${o.customer?.customerCode ? ` (ID ${o.customer.customerCode})` : ""}`;

const COL: Record<string, PrintCol> = {
  bill:       { header: "Bill No", shared: true, cell: (o: Row) => o.billNo },
  token:      { header: "Token", shared: true, cell: (o: Row) => o.tokenNo },
  date:       { header: "Date", shared: true, cell: (o: Row) => formatDate(o.recDate) },
  customer:   { header: "Customer", shared: true, cell: (o: Row) => custName(o) },
  phone:      { header: "Phone", shared: true, cell: (o: Row) => o.customer?.phone || "—" },
  area:       { header: "Area", shared: true, cell: (o: Row) => o.customer?.city || "—" },
  employeeName: { header: "Employee", shared: true, cell: (o: Row) => o.employee?.name ?? "—" },
  balance:    { header: "Balance", shared: true, align: "right", cell: (o: Row) => `${(o.orderBalance ?? 0).toFixed(3)}g` },
  model:      { header: "Model", cell: (o: Row) => o.model?.name ?? "—" },
  touch:      { header: "Touch / Purity", cell: (o: Row) => touchLabel(o) },
  weight:     { header: "Weight", shared: true, align: "right", cell: (o: Row) => (o.phoneOrder ? "—" : gMeasured(o.weight)) },
  givenWeight:{ header: "Given Weight", shared: true, align: "right", cell: (o: Row) => (o.phoneOrder ? "—" : gMeasured(o.weight)) },
  finalWt:    { header: "Final Wt", align: "right", cell: (o: Row) => gZero(o.finalWeight) },
  // Bill-level weights SUM across all items in the group (not just the primary row).
  finishedWt: { header: "Finished Wt", shared: true, align: "right", cell: (_o: Row, grp: OrderGroup<Row>) => gZero(grp.items.reduce((s, it) => s + (it.finishedWeight ?? 0), 0)) },
  wastage:    { header: "Wastage", shared: true, align: "right", cell: (_o: Row, grp: OrderGroup<Row>) => gNum(grp.items.reduce((s, it) => s + (it.wastage ?? 0), 0)) },
  totalWt:    { header: "Total Wt", shared: true, align: "right", cell: (_o: Row, grp: OrderGroup<Row>) => gZero(grp.items.reduce((s, it) => s + (it.finishedWeight ?? 0) + (it.wastage ?? 0), 0)) },
  employee:   { header: "Employee", shared: true, cell: (o: Row) => o.employee?.name ?? "—" },
  currentDue: { header: "Current Due", shared: true, align: "right", cell: (_o: Row, grp: OrderGroup<Row>) => dueText(grp.items) },
  due:        { header: "Due", shared: true, align: "right", cell: (_o: Row, grp: OrderGroup<Row>) => dueText(grp.items) },
  status:     { header: "Status", shared: true, cell: (o: Row) => o.status.charAt(0).toUpperCase() + o.status.slice(1) },
};

export const PRINT_COLUMNS: Record<string, PrintCol[]> = {
  receiving:  [COL.bill, COL.token, COL.date, COL.customer, COL.phone, COL.model, COL.touch, COL.weight, COL.status],
  processing: [COL.bill, COL.token, COL.date, COL.customer, COL.phone, COL.model, COL.weight, COL.employee, COL.status],
  completed:  [COL.bill, COL.token, COL.date, COL.customer, COL.phone, COL.model, COL.finishedWt, COL.wastage, COL.totalWt, COL.currentDue, COL.status],
  delivery:   [COL.bill, COL.token, COL.date, COL.customer, COL.phone, COL.model, COL.touch, COL.finalWt, COL.givenWeight, COL.finishedWt, COL.wastage, COL.totalWt, COL.status, COL.due],
  history:    [COL.token, COL.bill, COL.date, COL.customer, COL.area, COL.model, COL.weight, COL.finalWt, COL.finishedWt, COL.wastage, COL.totalWt, COL.balance, COL.status, COL.employeeName],
};

const pTh: React.CSSProperties = { textAlign: "left", padding: "5px 7px", fontSize: "11px", borderBottom: "2px solid #000", whiteSpace: "nowrap" };
const pTd: React.CSSProperties = { padding: "5px 7px", fontSize: "11px", verticalAlign: "top" };

export function PrintOrderTable({ title, orders, columns }: { title: string; orders: Row[]; columns: PrintCol[] }) {
  const groups = groupOrdersByBill(orders);
  return (
    <div className="print-wide-table" style={{ color: "#000" }}>
      <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px" }}>{SHOP_NAME}</h2>
      <h3 style={{ textAlign: "center", margin: "2px 0 14px", fontSize: "13px" }}>{title}</h3>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr>{columns.map((c, i) => <th key={i} style={{ ...pTh, textAlign: c.align ?? "left" }}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {groups.length === 0 ? (
            <tr><td style={pTd} colSpan={columns.length}>No records</td></tr>
          ) : (
            groups.map((grp) =>
              grp.items.map((item, idx) => {
                const first = idx === 0;
                const last = idx === grp.items.length - 1;
                const rowStyle: React.CSSProperties = {
                  background: first ? "#e2e8f0" : "#f8fafc",
                  borderBottom: last ? "2px solid #94a3b8" : "1px solid #e2e8f0",
                };
                return (
                  <tr key={item.id} style={rowStyle}>
                    {columns.map((c, ci) => {
                      const align = c.align ?? "left";
                      if (c.shared) {
                        return first ? (
                          <td key={ci} rowSpan={grp.items.length} style={{ ...pTd, textAlign: align, fontWeight: c === COL.bill ? 700 : undefined }}>
                            {c.cell(grp.primary, grp)}
                          </td>
                        ) : null;
                      }
                      return <td key={ci} style={{ ...pTd, textAlign: align }}>{c.cell(item, grp)}</td>;
                    })}
                  </tr>
                );
              })
            )
          )}
        </tbody>
      </table>
      <p style={{ marginTop: "14px", fontSize: "12px", fontWeight: 700 }}>Total Records: {groups.length}</p>
      <p style={{ marginTop: "2px", fontSize: "11px", textAlign: "right" }}>
        Generated on {new Date().toLocaleDateString("en-IN")}
      </p>
    </div>
  );
}
