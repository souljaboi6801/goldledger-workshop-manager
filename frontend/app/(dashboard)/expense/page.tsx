"use client";

export const dynamic = "force-dynamic";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { Plus, Loader2, Printer, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Form, FormField } from "@/components/ui/form";
import { Skeleton } from "@/components/ui/skeleton";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Combobox } from "@/components/ui/combobox";
import { CategoryBars, SpendingChart } from "@/components/expense-charts";
import { Cell, DateRange, Field, ListState, PanelHeading, RowsTable, SearchBox, Segmented, fieldClass } from "@/components/screen-parts";
import { PrintArea } from "@/components/print-area";
import { apiFetch, readError } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/utils";
import { EXPENSE_CATEGORIES } from "@/types";
import type { Expense } from "@/types";
import { format } from "date-fns";

const expenseSchema = z.object({
  category: z.string().min(1, "Category required"),
  amount: z.number().positive("Amount must be positive"),
  note: z.string().optional(),
  date: z.string().optional(),
});
type ExpenseForm = z.infer<typeof expenseSchema>;

interface ExpenseType { id: string; name: string; }

type View = "daily" | "monthly" | "yearly";

export default function ExpensePage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [view, setView] = useState<View>("monthly");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [search, setSearch] = useState("");
  const [printing, setPrinting] = useState(false);
  const [editTarget, setEditTarget] = useState<Expense | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);

  useEffect(() => {
    const after = () => setPrinting(false);
    window.addEventListener("afterprint", after);
    return () => window.removeEventListener("afterprint", after);
  }, []);

  const form = useForm<ExpenseForm>({
    resolver: zodResolver(expenseSchema),
    defaultValues: { category: "", amount: 0, note: "", date: new Date().toISOString().split("T")[0] },
  });

  const editForm = useForm<ExpenseForm>({
    resolver: zodResolver(expenseSchema),
    defaultValues: { category: "", amount: 0, note: "", date: "" },
  });

  const { data: expenses, isLoading } = useQuery({
    queryKey: ["expenses"],
    queryFn: async () => {
      const res = await apiFetch("/expenses");
      return (await res.json()).data as Expense[];
    },
  });

  const { data: expenseTypes = [] } = useQuery({
    queryKey: ["expense-types"],
    queryFn: async () => {
      const res = await apiFetch("/expense-types");
      return ((await res.json()).data ?? []) as ExpenseType[];
    },
  });

  // Merge the built-in categories with any saved expense types for the combobox.
  const categoryOptions = useMemo(() => {
    const names = Array.from(new Set([...EXPENSE_CATEGORIES, ...expenseTypes.map((t) => t.name)]));
    return names.map((n) => ({ value: n, label: n }));
  }, [expenseTypes]);

  const createMutation = useMutation({
    mutationFn: async (data: ExpenseForm) => {
      const res = await apiFetch("/expenses", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      toast.success("Expense recorded");
      setDialogOpen(false);
      form.reset({ category: "", amount: 0, note: "", date: new Date().toISOString().split("T")[0] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async (data: ExpenseForm & { id: string }) => {
      const { id, ...body } = data;
      const res = await apiFetch(`/expenses/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      toast.success("Expense updated");
      setEditTarget(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/expenses/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expenses"] });
      toast.success("Expense deleted");
      setDeleteTarget(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  // PART 1: inline-create a new expense category from the entry form.
  const handleCreateExpenseType = async (name: string, onChange: (v: string) => void) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    try {
      const res = await apiFetch("/expense-types", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed }),
      });
      if (!res.ok) throw new Error(await readError(res));
      onChange(trimmed);
      queryClient.invalidateQueries({ queryKey: ["expense-types"] });
      toast.success(`Category "${trimmed}" added`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create type");
    }
  };

  /* ── Filtering (drives table, charts, and print together) ── */
  const expensesAll = useMemo(() => expenses ?? [], [expenses]);
  const filterActive = !!(fromDate || toDate);
  const dateFiltered = useMemo(() => expensesAll.filter((e) => {
    const d = new Date(e.date);
    if (fromDate && d < new Date(fromDate)) return false;
    if (toDate && d > new Date(`${toDate}T23:59:59.999`)) return false;
    return true;
  }), [expensesAll, fromDate, toDate]);
  const chartSource = filterActive ? dateFiltered : expensesAll;

  /* ── Chart aggregations (client-side) ── */
  const dailyChart = useMemo(() => {
    const map = new Map<string, number>();
    chartSource.forEach((e) => {
      const d = new Date(e.date);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      map.set(key, (map.get(key) ?? 0) + e.amount);
    });
    let entries = [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
    if (!filterActive) entries = entries.slice(-30);
    return entries.map(([k, v]) => ({ label: format(new Date(k), "dd MMM"), amount: v }));
  }, [chartSource, filterActive]);

  const monthlyChart = useMemo(() => {
    if (!filterActive) {
      const year = new Date().getFullYear();
      const arr = Array.from({ length: 12 }, (_, i) => ({ label: format(new Date(year, i, 1), "MMM"), amount: 0 }));
      chartSource.forEach((e) => { const d = new Date(e.date); if (d.getFullYear() === year) arr[d.getMonth()].amount += e.amount; });
      return arr;
    }
    const map = new Map<string, number>();
    chartSource.forEach((e) => {
      const d = new Date(e.date);
      map.set(`${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`, (map.get(`${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`) ?? 0) + e.amount);
    });
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => {
      const [y, m] = k.split("-");
      return { label: format(new Date(+y, +m, 1), "MMM yy"), amount: v };
    });
  }, [chartSource, filterActive]);

  const yearlyChart = useMemo(() => {
    const map = new Map<number, number>();
    chartSource.forEach((e) => { const y = new Date(e.date).getFullYear(); map.set(y, (map.get(y) ?? 0) + e.amount); });
    let entries = [...map.entries()].sort((a, b) => a[0] - b[0]);
    if (!filterActive) entries = entries.slice(-5);
    return entries.map(([y, v]) => ({ label: String(y), amount: v }));
  }, [chartSource, filterActive]);

  const chartData = view === "daily" ? dailyChart : view === "monthly" ? monthlyChart : yearlyChart;
  const chartTotal = chartData.reduce((s, d) => s + d.amount, 0);
  const periodWord = view === "daily" ? "days" : view === "monthly" ? "months" : "years";
  const nonEmptyPeriods = chartData.filter((d) => d.amount > 0).length || chartData.length;
  const avg = nonEmptyPeriods ? chartTotal / nonEmptyPeriods : 0;

  const categoryTotals = useMemo(() => {
    const map = new Map<string, number>();
    chartSource.forEach((e) => map.set(e.category, (map.get(e.category) ?? 0) + e.amount));
    return [...map.entries()].map(([name, value]) => ({ name, value })).filter((c) => c.value > 0).sort((a, b) => b.value - a.value);
  }, [chartSource]);

  const printTotal = dateFiltered.reduce((s, e) => s + e.amount, 0);
  // PRINT-ONLY: group the filtered expenses by calendar month for monthly subtotals.
  const printMonthGroups = useMemo(() => {
    const map = new Map<string, { label: string; sortKey: string; items: Expense[]; total: number }>();
    const sorted = [...dateFiltered].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
    for (const e of sorted) {
      const d = new Date(e.date);
      const sortKey = `${d.getFullYear()}-${String(d.getMonth()).padStart(2, "0")}`;
      if (!map.has(sortKey)) map.set(sortKey, { label: format(d, "MMMM yyyy"), sortKey, items: [], total: 0 });
      const g = map.get(sortKey)!;
      g.items.push(e);
      g.total += e.amount;
    }
    return [...map.values()].sort((a, b) => (a.sortKey < b.sortKey ? -1 : 1));
  }, [dateFiltered]);
  const handlePrint = () => { setPrinting(true); setTimeout(() => window.print(), 120); };

  const openEdit = (expense: Expense) => {
    editForm.reset({
      category: expense.category,
      amount: expense.amount,
      note: expense.note ?? "",
      date: new Date(expense.date).toISOString().split("T")[0],
    });
    setEditTarget(expense);
  };

  const expenseForm = (which: typeof form, onSave: (v: ExpenseForm) => void, onCancel: () => void, saving: boolean, saveLabel: string) => (
    <Form {...which}>
      <form onSubmit={which.handleSubmit(onSave)} className="space-y-4">
        <FormField control={which.control} name="category" render={({ field, fieldState }) => (
          <Field label="Category *" group error={fieldState.error?.message}>
            <Combobox
              label="Category"
              options={categoryOptions}
              value={field.value}
              onValueChange={field.onChange}
              placeholder="Select or type a category..."
              searchPlaceholder="Search or type new..."
              emptyMessage="Type a name to create it"
              onCreateNew={(name) => handleCreateExpenseType(name, field.onChange)}
            />
          </Field>
        )} />
        <FormField control={which.control} name="amount" render={({ field, fieldState }) => (
          <Field label="Amount (₹) *" error={fieldState.error?.message}>
            <DecimalInput className={fieldClass} placeholder="0" value={field.value} onChange={(n) => field.onChange(n)} />
          </Field>
        )} />
        <FormField control={which.control} name="date" render={({ field }) => (
          <Field label="Date"><input type="date" className={fieldClass} {...field} /></Field>
        )} />
        <FormField control={which.control} name="note" render={({ field }) => (
          <Field label="Note"><input className={fieldClass} placeholder="Optional note..." {...field} /></Field>
        )} />
        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving && <Loader2 className="animate-spin" />} {saveLabel}</Button>
        </DialogFooter>
      </form>
    </Form>
  );

  const rows = dateFiltered.filter((e) => e.category.toLowerCase().includes(search.trim().toLowerCase()));
  const rangeNote = filterActive ? " (filtered range)" : "";

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-[32px] font-semibold leading-tight">Expenses</h1>
        <Button
          onClick={() => { form.reset({ category: "", amount: 0, note: "", date: new Date().toISOString().split("T")[0] }); setDialogOpen(true); }}
          className="w-full sm:w-auto"
        >
          <Plus /> Add Expense
        </Button>
      </div>

      {/* The dates drive the charts, the list and the print together */}
      <div className="mb-8 flex flex-wrap items-center gap-2">
        <DateRange from={fromDate} setFrom={setFromDate} to={toDate} setTo={setToDate} />
        {filterActive && <Button variant="ghost" onClick={() => { setFromDate(""); setToDate(""); }}>Clear Filter</Button>}
      </div>

      <div className="mb-10 grid gap-x-10 gap-y-10 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
        <section aria-label="Expense spending" className="min-w-0">
          <PanelHeading title={`Expense spending${rangeNote}`}>
            <Segmented label="Group by" value={view} onChange={setView}
              options={[{ value: "daily", label: "Daily" }, { value: "monthly", label: "Monthly" }, { value: "yearly", label: "Yearly" }]} />
          </PanelHeading>
          {isLoading ? (
            <Skeleton className="h-[320px] w-full" />
          ) : chartData.length === 0 ? (
            <ListState loading={false} empty title="No expense data for this period">{null}</ListState>
          ) : (
            <>
              <dl className="mb-4 flex flex-wrap gap-x-10 gap-y-2">
                <div>
                  <dt className="text-[15px] text-muted-foreground">Total across {chartData.length} {chartData.length === 1 ? periodWord.slice(0, -1) : periodWord}</dt>
                  <dd className="text-[30px] font-semibold leading-tight tabular-nums">{formatCurrency(chartTotal)}</dd>
                </div>
                <div>
                  <dt className="text-[15px] text-muted-foreground">Average per {periodWord.slice(0, -1)}</dt>
                  <dd className="text-[30px] font-semibold leading-tight tabular-nums">{formatCurrency(avg)}</dd>
                </div>
              </dl>
              <SpendingChart data={chartData} />
            </>
          )}
        </section>

        {categoryTotals.length > 0 && (
          <section aria-label="Breakdown by category" className="min-w-0">
            <PanelHeading title={`Breakdown by category${rangeNote}`} />
            <CategoryBars data={categoryTotals} />
          </section>
        )}
      </div>

      <section aria-label="Expense list">
        <PanelHeading title="All expenses" count={rows.length}>
          <SearchBox value={search} onChange={setSearch} placeholder="Search by category..." />
          <Button variant="outline" onClick={handlePrint} disabled={dateFiltered.length === 0}><Printer /> Print All Expenses</Button>
        </PanelHeading>
        <ListState loading={isLoading} empty={rows.length === 0} title="No expenses found"
          hint={search || filterActive ? "Try a different search or date" : "Use Add Expense to record the first one"}>
          <RowsTable cardsBelow={640}>
            <thead>
              <tr>
                <th>Date</th>
                <th>Category</th>
                <th className="num">Amount</th>
                <th className="after-num">Note</th>
                <th>By</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => (
                <tr key={e.id}>
                  <Cell label="Date" className="whitespace-nowrap tabular-nums">{formatDate(e.date)}</Cell>
                  <Cell label="Category" className="font-medium">{e.category}</Cell>
                  <Cell label="Amount" num className="font-semibold">{formatCurrency(e.amount)}</Cell>
                  <Cell label="Note" className="after-num break-words text-muted-foreground">{e.note || "—"}</Cell>
                  <Cell label="By" className="break-words text-muted-foreground">{e.createdBy ?? "—"}</Cell>
                  <td>
                    <div className="flex justify-end">
                      <Button variant="ghost" size="icon" title="Edit" aria-label={`Edit ${e.category} expense`} onClick={() => openEdit(e)}><Pencil /></Button>
                      <Button variant="ghost" size="icon" title="Delete" aria-label={`Delete ${e.category} expense`} className="hover:text-destructive" onClick={() => setDeleteTarget(e)}><Trash2 /></Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </RowsTable>
        </ListState>
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Add Expense</DialogTitle></DialogHeader>
          {expenseForm(form, (v) => createMutation.mutate(v), () => setDialogOpen(false), createMutation.isPending, "Save")}
        </DialogContent>
      </Dialog>

      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader><DialogTitle>Edit Expense</DialogTitle></DialogHeader>
          {expenseForm(editForm, (v) => { if (editTarget) updateMutation.mutate({ ...v, id: editTarget.id }); }, () => setEditTarget(null), updateMutation.isPending, "Save Changes")}
        </DialogContent>
      </Dialog>

      {/* Delete Expense confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Expense?</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && (
                <>Delete {deleteTarget.category} expense of {formatCurrency(deleteTarget.amount)} on{" "}
                {formatDate(deleteTarget.date)}? This cannot be undone.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteMutation.isPending}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={deleteMutation.isPending}
              onClick={(e) => {
                e.preventDefault();
                if (deleteTarget) deleteMutation.mutate(deleteTarget.id);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleteMutation.isPending && <Loader2 size={14} className="mr-2 animate-spin" />}
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Print source — compact, monthly-grouped expense list */}
      <PrintArea active={printing}>
        {printing && (
          <div style={{ color: "#000" }}>
            {/* Compact one-line header (no large heading) */}
            <div style={{ fontSize: "10px", color: "#475569", borderBottom: "1px solid #e2e8f0", marginBottom: "6px", paddingBottom: "4px" }}>
              Expense Report&nbsp;&nbsp;|&nbsp;&nbsp;Period: {fromDate || "start"} – {toDate || "today"}&nbsp;&nbsp;|&nbsp;&nbsp;Generated: {new Date().toLocaleDateString("en-IN")}
            </div>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr style={{ borderBottom: "1.5px solid #000" }}>
                  <th style={{ textAlign: "left", padding: "4px 6px", fontSize: "10px", fontWeight: 700 }}>Date</th>
                  <th style={{ textAlign: "left", padding: "4px 6px", fontSize: "10px", fontWeight: 700 }}>Category</th>
                  <th style={{ textAlign: "right", padding: "4px 6px", fontSize: "10px", fontWeight: 700 }}>Amount</th>
                  <th style={{ textAlign: "left", padding: "4px 6px", fontSize: "10px", fontWeight: 700 }}>Note</th>
                </tr>
              </thead>
              <tbody>
                {printMonthGroups.map((g) => (
                  <React.Fragment key={g.sortKey}>
                    {g.items.map((e) => (
                      <tr key={e.id} style={{ borderBottom: "1px solid #e2e8f0" }}>
                        <td style={{ padding: "4px 6px", fontSize: "9px" }}>{formatDate(e.date)}</td>
                        <td style={{ padding: "4px 6px", fontSize: "9px" }}>{e.category}</td>
                        <td style={{ textAlign: "right", padding: "4px 6px", fontSize: "9px" }}>{formatCurrency(e.amount)}</td>
                        <td style={{ padding: "4px 6px", fontSize: "9px" }}>{e.note ?? "—"}</td>
                      </tr>
                    ))}
                    {/* Monthly subtotal row */}
                    <tr style={{ background: "#f1f5f9", borderTop: "1px solid #cbd5e1" }}>
                      <td colSpan={2} style={{ padding: "4px 6px", fontSize: "9px", fontWeight: 500 }}>{g.label} Total:</td>
                      <td style={{ padding: "4px 6px", fontSize: "9px", fontWeight: 500, textAlign: "right" }}>{formatCurrency(g.total)}</td>
                      <td style={{ padding: "4px 6px" }} />
                    </tr>
                  </React.Fragment>
                ))}
              </tbody>
            </table>
            <p style={{ marginTop: "8px", fontSize: "11px", fontWeight: 700 }}>Total: {formatCurrency(printTotal)}</p>
            <p style={{ marginTop: "2px", fontSize: "9px", textAlign: "right", color: "#475569" }}>{dateFiltered.length} record(s)</p>
          </div>
        )}
      </PrintArea>
    </div>
  );
}
