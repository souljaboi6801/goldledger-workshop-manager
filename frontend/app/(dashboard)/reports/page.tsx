"use client";

export const dynamic = "force-dynamic";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Eye, Printer } from "lucide-react";
import { groupOrdersByBill } from "@/lib/group-orders-by-bill";
import { describeDue, dueTimeline, getOrderCurrentDue } from "@/lib/order-due";
import { apiFetch } from "@/lib/api";
import { CustomerOrdersPrintSection, EmployeeOrdersPrintSection } from "@/components/customer-orders-print";
import { PrintOrderTable, PRINT_COLUMNS, type PrintCol } from "@/components/print-order-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  Cell, DateRange, DueCell, Fact, ItemsToggle, ListState, PanelHeading, PickOne, RowButton, RowsTable, SearchBox,
  Segmented, StageTabs, StatusBadge, dueTone, fieldClass, showPanel,
} from "@/components/screen-parts";
import { cn, formatDate } from "@/lib/utils";
import { formatMeasuredWeight } from "@/lib/weightCalc";
import { type BillOrder } from "@/components/order-bill";
import { OrderBillView } from "@/components/order-bill-view";
import { PrintArea } from "@/components/print-area";

type ReportRow = BillOrder & { id: string };

const shortDate = (d?: string | Date | null) => {
  const date = d ? new Date(d) : null;
  return date && !isNaN(date.getTime()) ? format(date, "dd/MM/yy") : "—";
};

/* ─── Shared search + date-range filter bar ──────────────────────── */
function filterByDateAndName(o: ReportRow, search: string, from: string, to: string): boolean {
  if (search.trim() && !(o.customer?.name ?? "").toLowerCase().includes(search.trim().toLowerCase())) return false;
  const d = o.recDate ? new Date(o.recDate) : null;
  if (from && d && d < new Date(from)) return false;
  if (to && d && d > new Date(`${to}T23:59:59.999`)) return false;
  return true;
}

function FilterBar({ search, setSearch, from, setFrom, to, setTo }: {
  search: string; setSearch: (v: string) => void;
  from: string; setFrom: (v: string) => void;
  to: string; setTo: (v: string) => void;
}) {
  return (
    <>
      <SearchBox value={search} onChange={setSearch} />
      <DateRange from={from} setFrom={setFrom} to={to} setTo={setTo} />
    </>
  );
}

/* ─── Reusable bill list: View + Print only, whole row clickable ──── */
const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";

function BillOrdersTable({
  orders, isLoading, title, controls, filtered = false, emptyText = "No orders found", tabName = "Orders",
  printColumns, showPrintAll = true, givenFinished = false, hideCustomer = false,
}: {
  orders: ReportRow[]; isLoading: boolean; title: React.ReactNode; controls?: React.ReactNode; filtered?: boolean;
  emptyText?: string; tabName?: string; printColumns?: PrintCol[]; showPrintAll?: boolean;
  /* Delivery tab: split the single "Weight" column into "Given Weight" + "Finished Weight". */
  givenFinished?: boolean;
  /* One customer's orders: the heading already names them. */
  hideCustomer?: boolean;
}) {
  const [selected, setSelected] = useState<ReportRow | null>(null);
  const [viewOpen, setViewOpen] = useState(false);
  // What the hidden #print-area should render for the next window.print():
  // 'bill' = full OrderBill (View modal), 'row' = a single table row, 'all' = whole table.
  const [printMode, setPrintMode] = useState<"bill" | "row" | "all" | null>(null);
  const [printRow, setPrintRow] = useState<ReportRow | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  // One row per bill (multi-item orders collapse into a single group, id-asc sorted).
  const groups = useMemo(() => groupOrdersByBill(orders), [orders]);
  const toggle = (key: string) =>
    setExpanded((prev) => {
      const n = new Set(prev);
      if (n.has(key)) n.delete(key); else n.add(key);
      return n;
    });

  // Clear our print-area after printing so it never collides with the other
  // print-areas mounted in the same view (customer-summary / all-customers).
  useEffect(() => {
    const after = () => setPrintMode(null);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  const openView = (o: ReportRow) => { setSelected(o); setViewOpen(true); };
  // FIX 2: per-row Print prints the relevant table columns (not the full bill)
  const printRowOnly = (o: ReportRow) => { setPrintRow(o); setPrintMode("row"); setTimeout(() => window.print(), 120); };
  const printBill = () => { setPrintMode("bill"); setTimeout(() => window.print(), 120); };
  const printAll = () => { setPrintMode("all"); setTimeout(() => window.print(), 120); };

  // Resolve a row to its full bill GROUP (all items sharing billNo+tokenNo) so the
  // bill is always consolidated — never a confusing per-item view with 0.000g fields.
  const billGroup = (row: ReportRow): ReportRow[] =>
    orders.filter((o) => o.billNo === row.billNo && o.tokenNo === row.tokenNo);
  const printCols = printColumns ?? PRINT_COLUMNS.delivery;

  return (
    <>
      <PanelHeading title={title} count={isLoading ? undefined : groups.length}>
        {controls}
        {/* Print All — same consolidated multi-item format as the Customer report */}
        {showPrintAll && (
          <Button variant="outline" onClick={printAll} disabled={isLoading || orders.length === 0}><Printer /> Print All {tabName}</Button>
        )}
      </PanelHeading>
      <ListState loading={isLoading} empty={groups.length === 0} title={emptyText} hint={filtered ? "Try a different name or date" : undefined}>
        <RowsTable compact cardsBelow={givenFinished ? 980 : hideCustomer ? 605 : 760}>
          <thead>
            <tr>
              <th>Bill No</th>
              {!hideCustomer && <th>Customer</th>}
              <th>Date</th>
              <th>Model</th>
              <th className="num">{givenFinished ? "Given Weight" : "Weight"}</th>
              {givenFinished && <><th className="num">Finished Weight</th><th className="num">Wastage</th><th className="num">Total Weight</th></>}
              <th className="num">Due</th>
              <th className="after-num">Status</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {groups.map((grp) => {
              const p = grp.primary;
              const multi = grp.items.length > 1;
              const isOpen = expanded.has(grp.key);
              // Bill-level weights SUM across all items in the group.
              const sumFinished = grp.items.reduce((s, it) => s + (it.finishedWeight ?? 0), 0);
              const sumWastage = grp.items.reduce((s, it) => s + (it.wastage ?? 0), 0);
              const sumTotalW = sumFinished + sumWastage;
              const anyCompleted = grp.items.some((it) => it.finishedWeight != null);
              return (
                <React.Fragment key={grp.key}>
                  <tr onClick={() => openView(p)} className="cursor-pointer">
                    <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${grp.tokenNo}`}>{grp.billNo}</Cell>
                    {!hideCustomer && (
                      <Cell label="Customer" className="font-medium" sub={p.customer?.phone || "No phone"}>{p.customer?.name ?? "—"}</Cell>
                    )}
                    <Cell label="Date" className="whitespace-nowrap tabular-nums">{shortDate(p.recDate)}</Cell>
                    <Cell label="Model">
                      {p.model?.name ?? "—"}{multi ? ` +${grp.items.length - 1} more` : ""}
                      {multi && <ItemsToggle count={grp.items.length} open={isOpen} onToggle={() => toggle(grp.key)} />}
                    </Cell>
                    {givenFinished ? (
                      <>
                        <Cell label="Given Weight" num className="font-semibold text-gold">{p.phoneOrder || !p.weight ? "—" : formatMeasuredWeight(p.weight)}</Cell>
                        <Cell label="Finished Weight" num>{sumFinished > 0 ? sumFinished.toFixed(3) : "—"}</Cell>
                        <Cell label="Wastage" num>{anyCompleted ? sumWastage.toFixed(3) : "—"}</Cell>
                        <Cell label="Total Weight" num>{sumTotalW > 0 ? sumTotalW.toFixed(3) : "—"}</Cell>
                      </>
                    ) : (
                      <Cell label="Weight" num className="font-semibold text-gold">{p.phoneOrder ? "—" : (p.weight ?? 0).toFixed(3)}</Cell>
                    )}
                    <DueCell label="Due" due={getOrderCurrentDue(grp.items).remaining} />
                    <Cell label="Status" className="after-num"><StatusBadge status={p.status} /></Cell>
                    <td className={cn("act", hideCustomer && "col-span-full")}>
                      <div className="flex justify-end">
                        <Button variant="ghost" size="icon" title="View bill" aria-label={`View bill ${grp.billNo}`}
                          onClick={(e) => { e.stopPropagation(); openView(p); }}><Eye /></Button>
                        <Button variant="ghost" size="icon" title="Print this row" aria-label={`Print row for bill ${grp.billNo}`}
                          onClick={(e) => { e.stopPropagation(); printRowOnly(p); }}><Printer /></Button>
                      </div>
                    </td>
                  </tr>
                  {multi && isOpen && grp.items.map((it) => (
                    <tr key={it.id} className="bg-muted">
                      <td />{!hideCustomer && <td />}<td />
                      <td colSpan={givenFinished ? 8 : 5}>
                        <span className="text-muted-foreground">↳</span> {it.model?.name ?? "—"}
                        {(it.finalWeight ?? 0) > 0 && <span className="text-muted-foreground">, final {(it.finalWeight ?? 0).toFixed(3)} g</span>}
                      </td>
                    </tr>
                  ))}
                </React.Fragment>
              );
            })}
          </tbody>
        </RowsTable>
      </ListState>

      {/* Hidden print source (revealed by the @media print rules) */}
      <PrintArea active={printMode !== null}>
        {printMode === "bill" && selected && <OrderBillView billNo={selected.billNo} tokenNo={selected.tokenNo} fallback={billGroup(selected)} />}
        {printMode === "all" && <PrintOrderTable title={`${tabName} Report`} orders={orders} columns={printCols} />}
        {printMode === "row" && printRow && <PrintOrderTable title={`${tabName} Report`} orders={billGroup(printRow)} columns={printCols} />}
      </PrintArea>

      {/* View modal */}
      <Dialog open={viewOpen} onOpenChange={setViewOpen}>
        <DialogContent className="max-w-[600px]">
          <DialogHeader><DialogTitle>Order Bill, Token #{selected?.tokenNo}</DialogTitle></DialogHeader>
          {selected && (
            <div tabIndex={0} role="region" aria-label="Bill" className="max-h-[70vh] overflow-y-auto rounded-md border outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <OrderBillView billNo={selected.billNo} tokenNo={selected.tokenNo} fallback={billGroup(selected)} />
            </div>
          )}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setViewOpen(false)}>Close</Button>
            <Button onClick={printBill}><Printer /> Print Bill</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/* ─── A status report tab (mirrors an Orders Management tab) ──────── */
function StatusReportTab({ status, emptyText, tabName }: { status: string; emptyText: string; tabName: string }) {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-status", status],
    queryFn: async () => {
      const res = await apiFetch(`/reports?status=${status}`);
      if (!res.ok) return [] as ReportRow[];
      return ((await res.json()).data ?? []) as ReportRow[];
    },
  });
  const rows = data.filter((o) => filterByDateAndName(o, search, from, to));
  // delivered status uses the "delivery" column preset key
  const isDelivery = status === "delivered";
  const colKey = isDelivery ? "delivery" : status;
  return (
    <BillOrdersTable title={`${tabName} orders`} controls={<FilterBar search={search} setSearch={setSearch} from={from} setFrom={setFrom} to={to} setTo={setTo} />} filtered={!!(search || from || to)}
      orders={rows} isLoading={isLoading} emptyText={emptyText} tabName={tabName} printColumns={PRINT_COLUMNS[colKey]} givenFinished={isDelivery} />
  );
}

/* ─── FIX 4: merged Receiving & Pending tab ──────────────────────── */
function ReceivingPendingReport() {
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-receiving-pending"],
    queryFn: async () => {
      const res = await apiFetch("/reports/receiving-pending");
      if (!res.ok) return [] as ReportRow[];
      return ((await res.json()).data ?? []) as ReportRow[];
    },
  });
  const rows = data.filter((o) => filterByDateAndName(o, search, from, to));
  return (
    <BillOrdersTable title="Receiving and pending orders" controls={<FilterBar search={search} setSearch={setSearch} from={from} setFrom={setFrom} to={to} setTo={setTo} />} filtered={!!(search || from || to)}
      orders={rows} isLoading={isLoading} emptyText="No receiving or pending orders" tabName="Receiving & Pending" printColumns={PRINT_COLUMNS.receiving} />
  );
}

/* ─── Orders drill-down table (Customers / Employees) ────────────── */
function OrdersDrillTable({ url, customer }: {
  url: string;
  customer: { name: string; customerCode?: string | null; phone?: string | null; totalDue?: number | null };
}) {
  const { data = [], isLoading } = useQuery({
    queryKey: ["drill-orders", url],
    queryFn: async () => {
      const res = await apiFetch(url);
      if (!res.ok) throw new Error("Failed to load orders");
      const json = await res.json();
      return (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
    },
  });

  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };

  return (
    <div>
      <BillOrdersTable orders={data} isLoading={isLoading} showPrintAll={false} hideCustomer title={customer.name}
        controls={<Button variant="outline" onClick={handlePrint} disabled={isLoading || data.length === 0}><Printer /> Print All Orders</Button>} />
      {customer && (
        <PrintArea active={printing}>
          {printing && (
            <>
              <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
              <h3 style={{ textAlign: "center", margin: "2px 0 14px", fontSize: "13px", color: "#000" }}>Customer Order Summary</h3>
              <CustomerOrdersPrintSection
                name={customer.name} code={customer.customerCode} phone={customer.phone} totalDue={customer.totalDue} orders={data}
              />
              <p style={{ marginTop: "10px", fontSize: "11px", textAlign: "right", color: "#000" }}>
                Generated on {new Date().toLocaleDateString("en-IN")}
              </p>
            </>
          )}
        </PrintArea>
      )}
    </div>
  );
}

/* ─── Employee drill-down: grouped orders an employee worked on ──── */
function EmployeeOrdersTable({ url, employeeName }: { url: string; employeeName: string }) {
  const { data = [], isLoading } = useQuery({
    queryKey: ["emp-drill-orders", url],
    queryFn: async () => {
      const res = await apiFetch(url);
      if (!res.ok) throw new Error("Failed to load orders");
      const json = await res.json();
      return (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
    },
  });
  const groups = useMemo(() => groupOrdersByBill(data), [data]);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };
  const fmtTime = (d?: string | null) => {
    if (!d) return "—";
    const dt = new Date(d);
    return isNaN(dt.getTime()) ? "—" : dt.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
  };
  const wt = (v?: number | null, phone?: boolean) => (phone || !v ? "—" : v.toFixed(3));

  return (
    <div>
      <PanelHeading title={employeeName} count={isLoading ? undefined : groups.length}>
        <Button variant="outline" onClick={handlePrint} disabled={groups.length === 0}><Printer /> Print All Orders</Button>
      </PanelHeading>
      <ListState loading={isLoading} empty={groups.length === 0} title="No orders found">
        <RowsTable compact cardsBelow={560}>
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Customer</th>
              <th>Date</th>
              <th className="num">Weight</th>
              <th className="after-num">Model, final weight</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((grp) => {
              const p = grp.primary;
              return (
                <tr key={grp.key}>
                  <Cell label="Bill No" className="whitespace-nowrap font-semibold"
                    sub={<>Token {grp.tokenNo}{grp.items.length > 1 && <span className="block">{grp.items.length} items</span>}</>}>
                    {grp.billNo}
                  </Cell>
                  <Cell label="Customer" className="font-medium" sub={p.customer?.phone || "—"}>{p.customer?.name ?? "—"}</Cell>
                  <Cell label="Date" className="whitespace-nowrap tabular-nums" sub={fmtTime(p.recDate)}>{shortDate(p.recDate)}</Cell>
                  <Cell label="Weight" num className="font-semibold text-gold">{wt(p.weight, p.phoneOrder)}</Cell>
                  <Cell label="Model, final weight" className="after-num">
                    {grp.items.map((it) => (
                      <span key={it.id} className="flex justify-between gap-3">
                        <span>{it.model?.name ?? "—"}</span>
                        <span className="tabular-nums">{wt(it.finalWeight)}</span>
                      </span>
                    ))}
                  </Cell>
                </tr>
              );
            })}
          </tbody>
        </RowsTable>
      </ListState>
      {employeeName && (
        <PrintArea active={printing}>
          {printing && (
            <>
              <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
              <h3 style={{ textAlign: "center", margin: "2px 0 14px", fontSize: "13px", color: "#000" }}>Employee Order Summary</h3>
              <EmployeeOrdersPrintSection name={employeeName} orders={data} />
              <p style={{ marginTop: "10px", fontSize: "11px", textAlign: "right", color: "#000" }}>
                Generated on {new Date().toLocaleDateString("en-IN")}
              </p>
            </>
          )}
        </PrintArea>
      )}
    </div>
  );
}

/* ─── Customers report (expandable + search) ─────────────────────── */
interface CustomerRow {
  customerId: string;
  _count?: { id: number };
  customer?: { id: string; name: string; phone: string | null; totalDue: number; customerCode?: string | null };
}

function CustomersReport() {
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-top-customers"],
    queryFn: async () => {
      const res = await apiFetch("/reports?type=top-customers");
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as CustomerRow[];
    },
  });
  const rows = data.filter((c) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (c.customer?.name?.toLowerCase() ?? "").includes(q)
      || (c.customer?.phone ?? "").includes(q)
      || (c.customer?.customerCode ?? "").toLowerCase().includes(q);
  });

  // "Print All Customers": fetch every (filtered) customer's orders, then print.
  const [printAllData, setPrintAllData] = useState<{ customer: CustomerRow["customer"]; orders: ReportRow[] }[] | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    const after = () => setPrintingAll(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrintAllCustomers = async () => {
    setPreparing(true);
    try {
      const results = await Promise.all(rows.map(async (c) => {
        const cid = c.customer?.id ?? c.customerId;
        const res = await apiFetch(`/customers/${cid}/orders`);
        const json = await res.json();
        const orders = (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
        return { customer: c.customer, orders };
      }));
      setPrintAllData(results);
      setPrintingAll(true);
      setTimeout(() => window.print(), 200);
    } finally {
      setPreparing(false);
    }
  };

  const detailRef = useRef<HTMLElement>(null);
  const picked = data.find((c) => (c.customer?.id ?? c.customerId) === selectedId);

  return (
    <div className="grid items-start gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <section aria-label="Customers" className="min-w-0">
        <PanelHeading title="Customers" count={rows.length}>
          <Button variant="outline" onClick={handlePrintAllCustomers} disabled={preparing || rows.length === 0}>
            <Printer /> {preparing ? "Preparing…" : "Print All Customers"}
          </Button>
        </PanelHeading>
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name, phone or customer ID..." className="mb-4 sm:w-full" />
        <ListState loading={isLoading} empty={rows.length === 0} title="No customers found">
          <RowsTable compact cardsBelow={320} className="max-xl:max-h-[45dvh]">
            <thead>
              <tr><th>Customer</th><th className="num">Orders</th><th className="num">Due</th></tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const cid = c.customer?.id ?? c.customerId;
                return (
                  <tr key={cid} onClick={() => { setSelectedId(cid); showPanel(detailRef); }} data-selected={cid === selectedId} className="cursor-pointer">
                    <Cell label="Customer" sub={<>{c.customer?.customerCode && `ID ${c.customer.customerCode}, `}{c.customer?.phone || "No phone"}</>}>
                      <RowButton>{c.customer?.name ?? "—"}</RowButton>
                    </Cell>
                    <Cell label="Orders" num>{c._count?.id ?? 0}</Cell>
                    <DueCell label="Due" due={c.customer?.totalDue ?? 0} />
                  </tr>
                );
              })}
            </tbody>
          </RowsTable>
        </ListState>
      </section>

      <section ref={detailRef} aria-label="Customer's orders" className="min-w-0">
        {selectedId && picked ? (
          <OrdersDrillTable key={selectedId} url={`/customers/${selectedId}/orders`}
            customer={{ name: picked.customer?.name ?? "—", customerCode: picked.customer?.customerCode, phone: picked.customer?.phone, totalDue: picked.customer?.totalDue }} />
        ) : (
          <PickOne>Click a customer to view their order history</PickOne>
        )}
      </section>

      <PrintArea active={printingAll}>
        {printingAll && printAllData && (
          <>
            <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
            <h3 style={{ textAlign: "center", margin: "2px 0 16px", fontSize: "13px", color: "#000" }}>Full Customer &amp; Orders Report</h3>
            {printAllData.map((row, i) => (
              <CustomerOrdersPrintSection key={i}
                name={row.customer?.name ?? "—"} code={row.customer?.customerCode}
                phone={row.customer?.phone} totalDue={row.customer?.totalDue} orders={row.orders} />
            ))}
            <hr style={{ border: "none", borderTop: "1px solid #000", margin: "12px 0" }} />
            <p style={{ fontSize: "12px", color: "#000", margin: 0 }}>Total Customers: {printAllData.length}</p>
            <p style={{ marginTop: "4px", fontSize: "11px", textAlign: "right", color: "#000" }}>
              Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
          </>
        )}
      </PrintArea>
    </div>
  );
}

/* ─── Employees report (expandable drill-down) ───────────────────── */
interface EmployeeRow {
  employeeId: string | null;
  _count?: { id: number };
  employee?: { id: string; name: string; phone: string | null; role: string };
}

function EmployeesReport() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-employees"],
    queryFn: async () => {
      const res = await apiFetch("/reports?type=employee");
      if (!res.ok) return [];
      return ((await res.json()).data ?? []) as EmployeeRow[];
    },
  });
  const rows = data.filter((r) => r.employee);

  // "Print All Employees": fetch every employee's orders, then print.
  const [printAllData, setPrintAllData] = useState<{ name: string; orders: ReportRow[] }[] | null>(null);
  const [printingAll, setPrintingAll] = useState(false);
  const [preparing, setPreparing] = useState(false);
  useEffect(() => {
    const after = () => setPrintingAll(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);
  const handlePrintAllEmployees = async () => {
    setPreparing(true);
    try {
      const results = await Promise.all(rows.map(async (r) => {
        const res = await apiFetch(`/employees/${r.employee!.id}/orders`);
        const json = await res.json();
        const orders = (Array.isArray(json) ? json : json.data ?? []) as ReportRow[];
        return { name: r.employee!.name, orders };
      }));
      setPrintAllData(results);
      setPrintingAll(true);
      setTimeout(() => window.print(), 200);
    } finally {
      setPreparing(false);
    }
  };

  const detailRef = useRef<HTMLElement>(null);
  const picked = rows.find((r) => r.employee!.id === selectedId);

  return (
    <div className="grid items-start gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
      <section aria-label="Employees" className="min-w-0">
        <PanelHeading title="Employees" count={rows.length}>
          <Button variant="outline" onClick={handlePrintAllEmployees} disabled={preparing || rows.length === 0}>
            <Printer /> {preparing ? "Preparing…" : "Print All Employees"}
          </Button>
        </PanelHeading>
        <ListState loading={isLoading} empty={rows.length === 0} title="No employees found">
          <RowsTable compact cardsBelow={320} className="max-xl:max-h-[45dvh]">
            <thead>
              <tr><th>Employee Name</th><th>Status</th><th className="num">Orders Handled</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.employee!.id} onClick={() => { setSelectedId(r.employee!.id); showPanel(detailRef); }} data-selected={r.employee!.id === selectedId} className="cursor-pointer">
                  <Cell label="Employee Name" sub={r.employee!.phone || "No phone"}><RowButton>{r.employee!.name}</RowButton></Cell>
                  <Cell label="Status" className="capitalize">{r.employee!.role ?? "—"}</Cell>
                  <Cell label="Orders Handled" num>{r._count?.id ?? 0}</Cell>
                </tr>
              ))}
            </tbody>
          </RowsTable>
        </ListState>
      </section>

      <section ref={detailRef} aria-label="Employee's orders" className="min-w-0">
        {picked ? (
          <EmployeeOrdersTable key={selectedId} url={`/employees/${selectedId}/orders`} employeeName={picked.employee!.name} />
        ) : (
          <PickOne>Click an employee to view their orders</PickOne>
        )}
      </section>

      <PrintArea active={printingAll}>
        {printingAll && printAllData && (
          <>
            <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px", color: "#000" }}>{SHOP_NAME}</h2>
            <h3 style={{ textAlign: "center", margin: "2px 0 16px", fontSize: "13px", color: "#000" }}>Full Employee &amp; Orders Report</h3>
            {printAllData.map((e, i) => (
              <EmployeeOrdersPrintSection key={i} name={e.name} orders={e.orders} />
            ))}
            <hr style={{ border: "none", borderTop: "1px solid #000", margin: "12px 0" }} />
            <p style={{ fontSize: "12px", color: "#000", margin: 0 }}>Total Employees: {printAllData.length}</p>
            <p style={{ marginTop: "4px", fontSize: "11px", textAlign: "right", color: "#000" }}>
              Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
          </>
        )}
      </PrintArea>
    </div>
  );
}

/* ─── Due report (one line per bill + its payment timeline) ───────── */
interface DueOrderRow {
  id: string;
  tokenNo: number;
  billNo: string;
  customerName: string;
  customerCode: string | null;
  originalDue: number;
  totalPaid: number;
  currentBalance: number;
  lastPaymentDate: string | null;
  order: BillOrder;
}

/** "19.810g Shop owes": a due is never shown without its direction. */
function DueWithSide({ due }: { due: number }) {
  const { grams, label, side } = describeDue(due);
  return <>{grams}g {side === "clear" ? `✓ ${label}` : label}</>;
}

function DueReport() {
  const [filter, setFilter] = useState<"all" | "pending" | "cleared">("all");
  const [search, setSearch] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [selected, setSelected] = useState<DueOrderRow | null>(null);
  const [timelineOpen, setTimelineOpen] = useState(false);
  // Drives the hidden #print-area: 'timeline' = single timeline,
  // 'by-customer' = grouped-by-customer due report (the only Print-All).
  const [printMode, setPrintMode] = useState<"timeline" | "by-customer" | null>(null);

  const { data: rows = [], isLoading } = useQuery({
    queryKey: ["reports-due-grouped", filter],
    queryFn: async () => {
      const res = await apiFetch(`/reports/due?filter=${filter}`);
      return ((await res.json()).data ?? []) as DueOrderRow[];
    },
  });

  const filtered = rows.filter((r) => {
    if (search.trim() && !r.customerName.toLowerCase().includes(search.trim().toLowerCase())) return false;
    const d = r.order.recDate ? new Date(r.order.recDate) : null;
    if (from && d && d < new Date(from)) return false;
    if (to && d && d > new Date(`${to}T23:59:59.999`)) return false;
    return true;
  });

  const openTimeline = (r: DueOrderRow) => { setSelected(r); setTimelineOpen(true); };

  const filterLabel = filter === "pending" ? "Due Pending" : filter === "cleared" ? "Due Cleared" : "All Orders";
  const handlePrintTimeline = () => { setPrintMode("timeline"); setTimeout(() => window.print(), 120); };
  const handlePrintByCustomer = () => { setPrintMode("by-customer"); setTimeout(() => window.print(), 120); };

  // Group the filtered due rows by customer for the grouped print-out.
  const dueByCustomer = (() => {
    const map = new Map<string, { name: string; code: string | null; rows: DueOrderRow[] }>();
    for (const r of filtered) {
      const key = `${r.customerName}|${r.customerCode ?? ""}`;
      if (!map.has(key)) map.set(key, { name: r.customerName, code: r.customerCode, rows: [] });
      map.get(key)!.rows.push(r);
    }
    return [...map.values()];
  })();
  // Two totals: gold owed by customers and gold owed by the shop must not cancel out.
  const customersOwe = filtered.reduce((s, r) => s + Math.max(0, r.currentBalance), 0);
  const shopOwes = filtered.reduce((s, r) => s + Math.max(0, -r.currentBalance), 0);

  // Clear print-area after printing (avoids collision with other print-areas).
  useEffect(() => {
    const after = () => setPrintMode(null);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  return (
    <div>
      <PanelHeading title="Due records" count={isLoading ? undefined : filtered.length}>
        <select aria-label="Show" value={filter} onChange={(e) => setFilter(e.target.value as "all" | "pending" | "cleared")} className={cn(fieldClass, "cursor-pointer sm:w-40")}>
          <option value="all">All Orders</option>
          <option value="pending">Due Pending</option>
          <option value="cleared">Due Cleared</option>
        </select>
        <SearchBox value={search} onChange={setSearch} />
        <DateRange from={from} setFrom={setFrom} to={to} setTo={setTo} />
        <Button variant="outline" onClick={handlePrintByCustomer} disabled={filtered.length === 0}><Printer /> Print All Due Records</Button>
      </PanelHeading>

      <ListState loading={isLoading} empty={filtered.length === 0} title="No orders with due">
        <RowsTable cardsBelow={760}>
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Customer</th>
              <th className="num">Original Due</th>
              <th className="num">Current Balance</th>
              <th className="after-num">Status</th>
              <th><span className="sr-only">Timeline</span></th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={r.id} onClick={() => openTimeline(r)} className="cursor-pointer">
                <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${r.tokenNo}`}>{r.billNo}</Cell>
                <Cell label="Customer" className="font-medium" sub={r.customerCode ? `ID ${r.customerCode}` : undefined}>{r.customerName}</Cell>
                <DueCell label="Original Due" due={r.originalDue} quiet />
                <DueCell label="Current Balance" due={r.currentBalance} />
                <Cell label="Status" className="after-num">
                  <Badge variant={describeDue(r.currentBalance).side === "clear" ? "secondary" : "warning"}>
                    {describeDue(r.currentBalance).side === "clear" ? "Cleared" : "Pending"}
                  </Badge>
                </Cell>
                <td className="text-right">
                  <Button variant="outline" onClick={(e) => { e.stopPropagation(); openTimeline(r); }}><Eye /> View Timeline</Button>
                </td>
              </tr>
            ))}
          </tbody>
        </RowsTable>
      </ListState>

      {/* Timeline modal */}
      <Dialog open={timelineOpen} onOpenChange={setTimelineOpen}>
        <DialogContent className="sm:max-w-[480px]">
          <DialogHeader>
            <DialogTitle>Due Timeline, Bill {selected?.billNo} (Token {selected?.tokenNo})</DialogTitle>
          </DialogHeader>
          {selected && (() => {
            const { original, steps, returnedAtDelivery } = dueTimeline(selected.order);
            return (
              <div>
                <dl className="grid grid-cols-2 gap-4 rounded-md bg-muted px-4 py-3">
                  <Fact label="Customer">{selected.customerName}</Fact>
                  <Fact label="Original Due"><span className={dueTone(original)}><DueWithSide due={original} /></span></Fact>
                </dl>
                {steps.length === 0 ? (
                  <p className="py-6 text-center text-muted-foreground">
                    {returnedAtDelivery ? "✓ Gold returned to the customer at delivery" : "No payments recorded yet"}
                  </p>
                ) : (
                  <ol className="ml-1.5 mt-5 max-h-[50vh] space-y-5 overflow-y-auto border-l-2 pl-5">
                    {steps.map((p, i) => (
                      <li key={i} className="text-[15px]">
                        <p className="text-sm tabular-nums text-muted-foreground">
                          {formatDate(p.paidAt)}, {new Date(p.paidAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                        <p>{p.byShop ? "Returned by shop:" : "Paid:"} <strong className="font-semibold tabular-nums">{p.amountPaid.toFixed(3)}g</strong></p>
                        <p>Remaining: <strong className={cn("font-semibold tabular-nums", dueTone(p.due))}><DueWithSide due={p.due} /></strong></p>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            );
          })()}
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => setTimelineOpen(false)}>Close</Button>
            <Button onClick={handlePrintTimeline}><Printer /> Print</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Hidden print source — revealed by @media print rules in globals.css */}
      <PrintArea active={printMode !== null}>
        {printMode === "timeline" && selected && (() => {
          const { original, steps, returnedAtDelivery } = dueTimeline(selected.order);
          return (
            <div style={{ color: "#000", padding: "20px" }}>
              <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px" }}>{SHOP_NAME}</h2>
              <h3 style={{ textAlign: "center", fontSize: "14px", margin: "4px 0 0" }}>
                Due Timeline — Bill {selected.billNo} (Token {selected.tokenNo})
              </h3>
              <p style={{ fontSize: "12px", color: "#666", margin: "8px 0 0" }}>
                Customer: {selected.customerName}{selected.customerCode ? ` (ID ${selected.customerCode})` : ""}
              </p>
              <hr style={{ margin: "12px 0", border: "none", borderTop: "1px solid #999" }} />
              <p style={{ margin: 0, fontSize: "13px" }}><strong>Original Due:</strong> <DueWithSide due={original} /></p>
              <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "12px" }}>
                <thead>
                  <tr style={{ borderBottom: "2px solid #000" }}>
                    <th style={{ textAlign: "left", padding: "6px", fontSize: "12px" }}>Date</th>
                    <th style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>Amount</th>
                    <th style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>Remaining</th>
                  </tr>
                </thead>
                <tbody>
                  {steps.map((p, i) => {
                    return (
                      <tr key={i} style={{ borderBottom: "1px solid #ccc" }}>
                        <td style={{ padding: "6px", fontSize: "12px" }}>
                          {new Date(p.paidAt).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                        </td>
                        <td style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>{p.byShop ? "Returned by shop" : "Paid"} {p.amountPaid.toFixed(3)}g</td>
                        <td style={{ textAlign: "right", padding: "6px", fontSize: "12px" }}>
                          <DueWithSide due={p.due} />
                        </td>
                      </tr>
                    );
                  })}
                  {steps.length === 0 && (
                    <tr><td colSpan={3} style={{ padding: "10px 6px", fontSize: "12px", textAlign: "center" }}>
                      {returnedAtDelivery ? "✓ Gold returned to the customer at delivery" : "No payments recorded yet"}
                    </td></tr>
                  )}
                </tbody>
              </table>
              <p style={{ marginTop: "16px", fontSize: "11px", textAlign: "right" }}>
                Printed on {new Date().toLocaleDateString("en-IN")}
              </p>
            </div>
          );
        })()}

        {printMode === "by-customer" && (
          <div style={{ color: "#000", padding: "20px" }}>
            <h2 style={{ textAlign: "center", margin: 0, fontSize: "18px" }}>{SHOP_NAME} — Due Report</h2>
            <p style={{ textAlign: "center", fontSize: "12px", color: "#666", margin: "4px 0 16px" }}>
              Filter: {filterLabel} · Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
            {dueByCustomer.map((cust, ci) => (
              <div key={ci} className="customer-print-section" style={{ marginBottom: "18px" }}>
                <strong style={{ fontSize: "13px" }}>{cust.name}{cust.code ? ` · ID ${cust.code}` : ""}</strong>
                <table style={{ width: "100%", borderCollapse: "collapse", marginTop: "4px" }}>
                  <thead>
                    <tr style={{ borderBottom: "2px solid #000" }}>
                      <th style={{ textAlign: "left", padding: "5px 7px", fontSize: "11px" }}>Bill No</th>
                      <th style={{ textAlign: "left", padding: "5px 7px", fontSize: "11px" }}>Token</th>
                      <th style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}>Original Due</th>
                      <th style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}>Current Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cust.rows.map((r) => (
                      <tr key={r.id} style={{ borderBottom: "1px solid #ccc" }}>
                        <td style={{ padding: "5px 7px", fontSize: "11px" }}>{r.billNo}</td>
                        <td style={{ padding: "5px 7px", fontSize: "11px" }}>{r.tokenNo}</td>
                        <td style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}><DueWithSide due={r.originalDue} /></td>
                        <td style={{ textAlign: "right", padding: "5px 7px", fontSize: "11px" }}><DueWithSide due={r.currentBalance} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
            <hr style={{ border: "none", borderTop: "1px solid #000", margin: "12px 0" }} />
            <p style={{ fontSize: "12px", fontWeight: 700, margin: 0 }}>
              Customers owe: {customersOwe.toFixed(3)}g · Shop owes: {shopOwes.toFixed(3)}g
            </p>
            <p style={{ marginTop: "4px", fontSize: "11px", textAlign: "right" }}>
              Total customers: {dueByCustomer.length} · Generated on {new Date().toLocaleDateString("en-IN")}
            </p>
          </div>
        )}
      </PrintArea>
    </div>
  );
}

/* ─── Delivery Report (by expected-delivery date) ────────────────── */
const toYmd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

type DeliveryStatus = "overdue" | "delivered" | "pending";
function deliveryStatusOf(o: ReportRow): DeliveryStatus {
  if (o.status === "delivered") return "delivered";
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const ed = o.expectedDelivery ? new Date(o.expectedDelivery) : null;
  if (ed && ed < startToday) return "overdue";
  return "pending";
}
const DELIVERY_LABEL: Record<DeliveryStatus, string> = { overdue: "Overdue", delivered: "Delivered", pending: "Pending" };
const DELIVERY_BADGE = { overdue: "destructive", delivered: "secondary", pending: "warning" } as const;

function DeliveryReport() {
  const today = new Date();
  const [from, setFrom] = useState(toYmd(today));
  const [to, setTo] = useState(toYmd(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 7)));
  const [overdueMode, setOverdueMode] = useState(false);
  const [printing, setPrinting] = useState(false);

  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  const { data = [], isLoading } = useQuery({
    queryKey: ["reports-delivery", overdueMode, from, to],
    queryFn: async () => {
      const url = overdueMode
        ? "/reports/delivery?overdue=true"
        : `/reports/delivery?from=${from}&to=${to}`;
      const res = await apiFetch(url);
      if (!res.ok) return [] as ReportRow[];
      return ((await res.json()).data ?? []) as ReportRow[];
    },
  });

  const setRange = (f: Date, t: Date) => { setOverdueMode(false); setFrom(toYmd(f)); setTo(toYmd(t)); };
  const quickToday = () => { const d = new Date(); setRange(d, d); };
  const quickTomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); setRange(d, d); };
  const quickWeek = () => { const d = new Date(); setRange(d, new Date(d.getFullYear(), d.getMonth(), d.getDate() + 6)); };
  const quickOverdue = () => setOverdueMode(true);

  const counts = useMemo(() => {
    let delivered = 0, pending = 0, overdue = 0;
    for (const o of data) {
      const s = deliveryStatusOf(o);
      if (s === "delivered") delivered++; else if (s === "overdue") overdue++; else pending++;
    }
    return { total: data.length, delivered, pending, overdue };
  }, [data]);

  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };

  const headers = ["Bill No", "Token", "Customer", "Mobile", "Area", "Model", "Weight", "Expected Delivery", "Status", "Employee"];
  const periodLabel = overdueMode ? "Overdue (past due, not delivered)" : `${from} – ${to}`;

  const QUICK = { Today: quickToday, Tomorrow: quickTomorrow, "This Week": quickWeek, Overdue: quickOverdue };

  return (
    <div>
      <PanelHeading title="Delivery report">
        <Button variant="outline" onClick={handlePrint} disabled={isLoading || data.length === 0}><Printer /> Print Delivery Report</Button>
      </PanelHeading>

      <div className="mb-5 flex flex-wrap items-center gap-x-4 gap-y-3">
        <DateRange label="Delivery" from={from} setFrom={(v) => { setOverdueMode(false); setFrom(v); }}
          to={to} setTo={(v) => { setOverdueMode(false); setTo(v); }} disabled={overdueMode} />
        <Segmented label="Quick dates" value={overdueMode ? "Overdue" : null} onChange={(v) => QUICK[v]()}
          options={(["Today", "Tomorrow", "This Week", "Overdue"] as const).map((v) => ({ value: v, label: v }))} />
      </div>

      <dl className="mb-6 grid max-w-2xl grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
        {([["Total", counts.total], ["Delivered", counts.delivered], ["Pending", counts.pending], ["Overdue", counts.overdue]] as const).map(([name, n]) => (
          <div key={name}>
            <dt className="text-[15px] text-muted-foreground">{name}</dt>
            <dd className={cn("text-[30px] font-semibold leading-tight tabular-nums", name === "Overdue" && n > 0 && "text-destructive")}>{n}</dd>
          </div>
        ))}
      </dl>

      <ListState loading={isLoading} empty={data.length === 0} title="No orders for this delivery period">
        <RowsTable cardsBelow={860}>
          <thead>
            <tr>
              <th>Bill No</th>
              <th>Customer</th>
              <th>Area</th>
              <th>Model</th>
              <th className="num">Weight</th>
              <th className="after-num">Expected Delivery</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {data.map((o) => {
              const s = deliveryStatusOf(o);
              return (
                <tr key={o.id}>
                  <Cell label="Bill No" className="whitespace-nowrap font-semibold" sub={`Token ${o.tokenNo}`}>{o.billNo}</Cell>
                  <Cell label="Customer" className="font-medium" sub={o.customer?.phone || "No phone"}>{o.customer?.name ?? "—"}</Cell>
                  <Cell label="Area">{o.customer?.city ?? "—"}</Cell>
                  <Cell label="Model" sub={o.employee?.name ?? "No employee"}>{o.model?.name ?? "—"}</Cell>
                  <Cell label="Weight" num className="font-semibold text-gold">{o.phoneOrder || !o.weight ? "—" : formatMeasuredWeight(o.weight)}</Cell>
                  <Cell label="Expected Delivery" className="after-num whitespace-nowrap tabular-nums">{shortDate(o.expectedDelivery)}</Cell>
                  <Cell label="Status"><Badge variant={DELIVERY_BADGE[s]}>{DELIVERY_LABEL[s]}</Badge></Cell>
                </tr>
              );
            })}
          </tbody>
        </RowsTable>
      </ListState>

      {/* Print source — compact, portrait */}
      <PrintArea active={printing}>
        {printing && (
          <div style={{ color: "#000" }}>
            <div style={{ fontSize: "10px", color: "#475569", borderBottom: "1px solid #e2e8f0", marginBottom: "6px", paddingBottom: "4px" }}>
              Delivery Report&nbsp;&nbsp;|&nbsp;&nbsp;{periodLabel}&nbsp;&nbsp;|&nbsp;&nbsp;Generated: {new Date().toLocaleDateString("en-IN")}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: "1.5px solid #000" }}>
                  {headers.map((h) => <th key={h} style={{ textAlign: "left", padding: "4px 6px", fontSize: "10px", fontWeight: 700 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {data.map((o) => (
                  <tr key={o.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.billNo}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.tokenNo}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.customer?.name ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.customer?.phone ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.customer?.city ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.model?.name ?? "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.phoneOrder || !o.weight ? "—" : `${formatMeasuredWeight(o.weight)}g`}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.expectedDelivery ? formatDate(o.expectedDelivery) : "—"}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{DELIVERY_LABEL[deliveryStatusOf(o)]}</td>
                    <td style={{ padding: "4px 6px", fontSize: "9px" }}>{o.employee?.name ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: "8px", fontSize: "10px", fontWeight: 600 }}>
              Total: {counts.total} orders&nbsp;&nbsp;|&nbsp;&nbsp;Delivered: {counts.delivered}&nbsp;&nbsp;|&nbsp;&nbsp;Pending: {counts.pending}&nbsp;&nbsp;|&nbsp;&nbsp;Overdue: {counts.overdue}
            </p>
          </div>
        )}
      </PrintArea>
    </div>
  );
}

/* The first four follow an order through the shop. */
const STAGES = [
  { value: "receiving-pending", label: "Receiving & Pending" },
  { value: "processing", label: "Processing" },
  { value: "completed", label: "Completed" },
  { value: "delivery", label: "Delivery" },
] as const;
const OTHERS = [
  { value: "delivery-report", label: "Delivery Report" },
  { value: "due", label: "Due" },
  { value: "customers", label: "Customers" },
  { value: "employees", label: "Employees" },
] as const;
type ReportTab = (typeof STAGES)[number]["value"] | (typeof OTHERS)[number]["value"];

export default function ReportsPage() {
  const [active, setActive] = useState<ReportTab>("receiving-pending");
  return (
    <div>
      <h1 className="mb-5 text-[32px] font-semibold leading-tight">Reports</h1>
      <StageTabs<ReportTab> label="Reports" tabs={STAGES} others={OTHERS} active={active} onChange={setActive} />

      {active === "receiving-pending" && <ReceivingPendingReport />}
      {active === "processing" && <StatusReportTab key={active} status="processing" emptyText="No processing orders" tabName="Processing" />}
      {active === "completed" && <StatusReportTab key={active} status="completed" emptyText="No completed orders" tabName="Completed" />}
      {active === "delivery" && <StatusReportTab key={active} status="delivered" emptyText="No delivered orders" tabName="Delivery" />}
      {active === "delivery-report" && <DeliveryReport />}
      {active === "due" && <DueReport />}
      {active === "customers" && <CustomersReport />}
      {active === "employees" && <EmployeesReport />}
    </div>
  );
}
