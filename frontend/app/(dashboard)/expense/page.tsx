"use client";

export const dynamic = "force-dynamic";

import React, { useEffect, useMemo, useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Receipt, Loader2, Printer, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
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
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input, inputClassName } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Combobox } from "@/components/ui/combobox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PrintArea } from "@/components/print-area";
import { apiFetch, readError } from "@/lib/api";
import { formatCurrency, formatDate } from "@/lib/utils";
import { EXPENSE_CATEGORIES } from "@/types";
import type { Expense } from "@/types";
import { format } from "date-fns";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  PieChart, Pie, Cell, Tooltip, Legend, ResponsiveContainer,
} from "recharts";

const expenseSchema = z.object({
  category: z.string().min(1, "Category required"),
  amount: z.number().positive("Amount must be positive"),
  note: z.string().optional(),
  date: z.string().optional(),
});
type ExpenseForm = z.infer<typeof expenseSchema>;

interface ExpenseType { id: string; name: string; }

const PIE_COLORS = ["var(--c-primary)", "#B8860B", "#DAA520", "#CD853F", "#D2691E", "#8B6914", "#F0A500", "#4f93c4"];
const SHOP_NAME = process.env.NEXT_PUBLIC_SHOP_NAME ?? "Demo Jewellery Works";
type View = "daily" | "monthly" | "yearly";

export default function ExpensePage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [view, setView] = useState<View>("monthly");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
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

  const columns: ColumnDef<Expense>[] = [
    { accessorKey: "date", header: "Date", cell: ({ row }) => formatDate(row.original.date) },
    { accessorKey: "category", header: "Category" },
    { accessorKey: "amount", header: "Amount", cell: ({ row }) => formatCurrency(row.original.amount) },
    { accessorKey: "note", header: "Note", cell: ({ row }) => row.original.note ?? "—" },
    { accessorKey: "createdBy", header: "By", cell: ({ row }) => row.original.createdBy ?? "—" },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div style={{ display: "flex", gap: "4px" }}>
          <button
            type="button"
            onClick={() => openEdit(row.original)}
            title="Edit"
            style={{ background: "transparent", border: "none", borderRadius: "6px", padding: "6px", color: "var(--c-primary)", cursor: "pointer", display: "inline-flex" }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--c-primary-light)")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            <Pencil size={16} />
          </button>
          <button
            type="button"
            onClick={() => setDeleteTarget(row.original)}
            title="Delete"
            style={{ background: "transparent", border: "none", borderRadius: "6px", padding: "6px", color: "#dc2626", cursor: "pointer", display: "inline-flex" }}
            onMouseEnter={(e) => (e.currentTarget.style.background = "#fef2f2")}
            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
          >
            <Trash2 size={16} />
          </button>
        </div>
      ),
    },
  ];

  const toggleBtn = (v: View, label: string) => (
    <button key={v} type="button" onClick={() => setView(v)}
      style={{
        padding: "6px 16px", fontSize: "13px", fontWeight: 600, cursor: "pointer",
        background: view === v ? "var(--c-primary)" : "white",
        color: view === v ? "white" : "#64748b",
        border: "1px solid #e2e8f0", borderLeft: v === "daily" ? "1px solid #e2e8f0" : "none",
        borderRadius: v === "daily" ? "6px 0 0 6px" : v === "yearly" ? "0 6px 6px 0" : "0",
      }}>
      {label}
    </button>
  );

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Receipt className="h-6 w-6 text-[var(--c-primary)]" /> Expenses
          </h2>
          <p className="text-muted-foreground text-sm mt-1">Track all business expenses</p>
        </div>
        <Button
          onClick={() => { form.reset({ category: "", amount: 0, note: "", date: new Date().toISOString().split("T")[0] }); setDialogOpen(true); }}
          className="bg-[var(--c-primary)] hover:bg-[var(--c-primary-dark)] text-white"
        >
          <Plus className="mr-2 h-4 w-4" /> Add Expense
        </Button>
      </div>

      {/* Spending chart with Daily / Monthly / Yearly toggle */}
      <div style={{ background: "#fff", border: "1px solid #e2e8f0", borderRadius: "10px", padding: "24px", boxShadow: "0 1px 3px rgba(0,0,0,0.04)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: "12px", marginBottom: "16px" }}>
          <h3 style={{ color: "#0f172a", fontSize: "15px", fontWeight: 600, margin: 0 }}>
            Expense Spending{filterActive ? " (filtered range)" : ""}
          </h3>
          <div style={{ display: "flex" }}>
            {toggleBtn("daily", "Daily")}
            {toggleBtn("monthly", "Monthly")}
            {toggleBtn("yearly", "Yearly")}
          </div>
        </div>

        {isLoading ? (
          <div className="h-[280px] w-full animate-pulse bg-slate-100 rounded" />
        ) : chartData.length === 0 ? (
          <div style={{ height: "200px", display: "flex", alignItems: "center", justifyContent: "center", color: "#94a3b8", fontSize: "14px" }}>No expense data for this period</div>
        ) : (
          <>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={chartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={{ stroke: "#e2e8f0" }} tickLine={false} interval="preserveStartEnd" />
                <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Number(v).toLocaleString("en-IN")}`} />
                <Tooltip formatter={(value) => [formatCurrency(Number(value)), "Spent"]} contentStyle={{ fontSize: "12px", borderRadius: "8px", border: "1px solid #e2e8f0" }} />
                <Bar dataKey="amount" name="Spent" fill="var(--c-primary)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
            <p style={{ color: "#475569", fontSize: "13px", marginTop: "12px", textAlign: "center" }}>
              <strong>Total:</strong> {formatCurrency(chartTotal)} across {chartData.length} {periodWord}
              &nbsp;·&nbsp; <strong>Average:</strong> {formatCurrency(avg)} per {periodWord.slice(0, -1)}
            </p>
          </>
        )}
      </div>

      {/* Category breakdown for the selected period */}
      {categoryTotals.length > 0 && (
        <Card>
          <CardHeader><CardTitle className="text-base">Breakdown by Category{filterActive ? " (filtered range)" : ""}</CardTitle></CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={categoryTotals} cx="50%" cy="50%" outerRadius={75} dataKey="value" nameKey="name">
                  {categoryTotals.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v) => formatCurrency(Number(v))} />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
              </PieChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Date range filter + print (drives table + charts) */}
      <div style={{ display: "flex", gap: "10px", alignItems: "center", flexWrap: "wrap" }}>
        <Input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="w-40" title="From date" />
        <span style={{ color: "#94a3b8" }}>–</span>
        <Input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="w-40" title="To date" />
        {filterActive && (
          <button type="button" onClick={() => { setFromDate(""); setToDate(""); }}
            style={{ fontSize: "12px", color: "var(--c-primary)", background: "none", border: "none", textDecoration: "underline", cursor: "pointer" }}>
            Clear Filter
          </button>
        )}
        <button type="button" onClick={handlePrint} disabled={dateFiltered.length === 0}
          style={{ marginLeft: "auto", background: "white", border: "1px solid var(--c-primary)", color: "var(--c-primary)", borderRadius: "6px", padding: "8px 16px", fontSize: "13px", fontWeight: 600, cursor: dateFiltered.length === 0 ? "not-allowed" : "pointer", opacity: dateFiltered.length === 0 ? 0.6 : 1, display: "inline-flex", alignItems: "center", gap: "6px" }}>
          <Printer size={15} /> Print All Expenses
        </button>
      </div>

      <DataTable columns={columns} data={dateFiltered} searchKey="category" searchPlaceholder="Search by category..." isLoading={isLoading} />

      {/* Add Expense dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Add Expense</DialogTitle></DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
              <FormField control={form.control} name="category" render={({ field }) => (
                <FormItem>
                  <FormLabel>Category *</FormLabel>
                  <FormControl>
                    <Combobox
                      options={categoryOptions}
                      value={field.value}
                      onValueChange={field.onChange}
                      placeholder="Select or type a category..."
                      searchPlaceholder="Search or type new..."
                      emptyMessage="Type a name to create it"
                      onCreateNew={(name) => handleCreateExpenseType(name, field.onChange)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="amount" render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount (₹) *</FormLabel>
                  <FormControl>
                    <DecimalInput className={inputClassName} placeholder="0" value={field.value} onChange={(n) => field.onChange(n)} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="date" render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl><Input type="date" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="note" render={({ field }) => (
                <FormItem>
                  <FormLabel>Note</FormLabel>
                  <FormControl><Input placeholder="Optional note..." {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button type="submit" className="bg-[var(--c-primary)] hover:bg-[var(--c-primary-dark)] text-white" disabled={createMutation.isPending}>
                  {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>

      {/* Edit Expense dialog */}
      <Dialog open={!!editTarget} onOpenChange={(open) => !open && setEditTarget(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Edit Expense</DialogTitle></DialogHeader>
          <Form {...editForm}>
            <form
              onSubmit={editForm.handleSubmit((v) => {
                if (editTarget) updateMutation.mutate({ ...v, id: editTarget.id });
              })}
              className="space-y-4"
            >
              <FormField control={editForm.control} name="category" render={({ field }) => (
                <FormItem>
                  <FormLabel>Category *</FormLabel>
                  <FormControl>
                    <Combobox
                      options={categoryOptions}
                      value={field.value}
                      onValueChange={field.onChange}
                      placeholder="Select or type a category..."
                      searchPlaceholder="Search or type new..."
                      emptyMessage="Type a name to create it"
                      onCreateNew={(name) => handleCreateExpenseType(name, field.onChange)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={editForm.control} name="amount" render={({ field }) => (
                <FormItem>
                  <FormLabel>Amount (₹) *</FormLabel>
                  <FormControl>
                    <DecimalInput className={inputClassName} placeholder="0" value={field.value} onChange={(n) => field.onChange(n)} />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={editForm.control} name="date" render={({ field }) => (
                <FormItem>
                  <FormLabel>Date</FormLabel>
                  <FormControl><Input type="date" {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={editForm.control} name="note" render={({ field }) => (
                <FormItem>
                  <FormLabel>Note</FormLabel>
                  <FormControl><Input placeholder="Optional note..." {...field} /></FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>Cancel</Button>
                <Button type="submit" className="bg-[var(--c-primary)] hover:bg-[var(--c-primary-dark)] text-white" disabled={updateMutation.isPending}>
                  {updateMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save Changes
                </Button>
              </DialogFooter>
            </form>
          </Form>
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
              style={{ background: "#dc2626", color: "white" }}
            >
              {deleteMutation.isPending ? <Loader2 size={14} className="animate-spin mr-2" /> : null}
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
