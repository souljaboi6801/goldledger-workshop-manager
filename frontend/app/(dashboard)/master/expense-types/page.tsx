"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { toast } from "sonner";
import { DeleteDialog, FormDialog, MasterHeading, RowActions, TextField } from "@/components/master-parts";
import { Cell, ListState, PanelHeading, RowsTable, SearchBox } from "@/components/screen-parts";
import { apiFetch, readError } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import type { ExpenseType } from "@/types";

const schema = z.object({ name: z.string().min(1, "Name required") });
type TypeForm = z.infer<typeof schema>;

export default function ExpenseTypesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseType | null>(null);

  const form = useForm<TypeForm>({ resolver: zodResolver(schema), defaultValues: { name: "" } });

  const { data: types = [], isLoading } = useQuery({
    queryKey: ["expense-types"],
    queryFn: async () => {
      const res = await apiFetch("/expense-types");
      return (await res.json()).data as ExpenseType[];
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: TypeForm) => {
      const res = await apiFetch("/expense-types", { method: "POST", body: JSON.stringify(data) });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expense-types"] });
      toast.success("Expense type created");
      setDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/expense-types/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["expense-types"] });
      toast.success("Expense type deleted");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setDeleteTarget(null),
  });

  const rows = types.filter((t) => t.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="max-w-3xl">
      <MasterHeading title="Expense Types" addLabel="Add Type" onAdd={() => { form.reset({ name: "" }); setDialogOpen(true); }} />
      <PanelHeading title="All types" count={isLoading ? undefined : rows.length}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search types..." />
      </PanelHeading>
      <ListState loading={isLoading} empty={rows.length === 0} title="No expense types found"
        hint={search ? "Try a different name" : "Use Add Type to add the first one"}>
        <RowsTable cardsBelow={0}>
          <thead>
            <tr>
              <th>Category Name</th>
              <th>Created</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((t) => (
              <tr key={t.id}>
                <Cell label="Category Name" className="break-words font-medium">{t.name}</Cell>
                <Cell label="Created" className="whitespace-nowrap tabular-nums">{formatDate(t.createdAt)}</Cell>
                <td><RowActions name={t.name} onDelete={() => setDeleteTarget(t)} /></td>
              </tr>
            ))}
          </tbody>
        </RowsTable>
      </ListState>

      <FormDialog title="Add Expense Type" open={dialogOpen} onOpenChange={setDialogOpen} form={form}
        onSave={(v) => createMutation.mutate(v)} saving={createMutation.isPending} saveLabel="Add Type">
        <TextField form={form} name="name" label="Category Name *" placeholder="e.g. Rent, Labour" />
      </FormDialog>

      <DeleteDialog title="Delete Expense Type" open={!!deleteTarget} onClose={() => setDeleteTarget(null)}
        onDelete={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} deleting={deleteMutation.isPending}>
        Delete <strong>{deleteTarget?.name}</strong>? This cannot be undone.
      </DeleteDialog>
    </div>
  );
}
