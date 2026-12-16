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
import type { GoldModel } from "@/types";

const modelSchema = z.object({ name: z.string().min(1, "Name required") });
type ModelForm = z.infer<typeof modelSchema>;

export default function ModelsPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<GoldModel | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<GoldModel | null>(null);

  const form = useForm<ModelForm>({ resolver: zodResolver(modelSchema), defaultValues: { name: "" } });

  const { data: models = [], isLoading } = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const res = await apiFetch("/models");
      return (await res.json()).data as GoldModel[];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: ModelForm) => {
      const res = await apiFetch(editing ? `/models/${editing.id}` : "/models", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["models"] });
      toast.success(editing ? "Model updated" : "Model created");
      setDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/models/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["models"] });
      toast.success("Model deleted");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setDeleteTarget(null),
  });

  const openForm = (model: GoldModel | null) => {
    setEditing(model);
    form.reset({ name: model?.name ?? "" });
    setDialogOpen(true);
  };

  const rows = models.filter((m) => m.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div className="max-w-3xl">
      <MasterHeading title="Models" addLabel="Add Model" onAdd={() => openForm(null)} />
      <PanelHeading title="All models" count={isLoading ? undefined : rows.length}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search models..." />
      </PanelHeading>
      <ListState loading={isLoading} empty={rows.length === 0} title="No models found"
        hint={search ? "Try a different name" : "Use Add Model to add the first one"}>
        <RowsTable cardsBelow={0}>
          <thead>
            <tr>
              <th>Model Name</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((m) => (
              <tr key={m.id}>
                <Cell label="Model Name" className="break-words font-medium">{m.name}</Cell>
                <td><RowActions name={m.name} onEdit={() => openForm(m)} onDelete={() => setDeleteTarget(m)} /></td>
              </tr>
            ))}
          </tbody>
        </RowsTable>
      </ListState>

      <FormDialog title={editing ? "Edit Model" : "Add Model"} open={dialogOpen} onOpenChange={setDialogOpen} form={form}
        onSave={(v) => saveMutation.mutate(v)} saving={saveMutation.isPending} saveLabel={editing ? "Save Changes" : "Add Model"}>
        <TextField form={form} name="name" label="Model Name *" placeholder="e.g. Ring" />
      </FormDialog>

      <DeleteDialog title="Delete Model" open={!!deleteTarget} onClose={() => setDeleteTarget(null)}
        onDelete={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} deleting={deleteMutation.isPending}>
        Delete <strong>{deleteTarget?.name}</strong>? This cannot be undone.
      </DeleteDialog>
    </div>
  );
}
