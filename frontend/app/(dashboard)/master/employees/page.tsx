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
import type { Employee } from "@/types";

const employeeSchema = z.object({
  name: z.string().min(1, "Name required"),
  role: z.string().min(1, "Role required"),
  phone: z.string().optional(),
});
type EmployeeForm = z.infer<typeof employeeSchema>;

export default function EmployeesPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);

  const form = useForm<EmployeeForm>({
    resolver: zodResolver(employeeSchema),
    defaultValues: { name: "", role: "", phone: "" },
  });

  const { data: employees = [], isLoading } = useQuery({
    queryKey: ["employees"],
    queryFn: async () => {
      const res = await apiFetch("/employees");
      return (await res.json()).data as Employee[];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: EmployeeForm) => {
      const res = await apiFetch(editing ? `/employees/${editing.id}` : "/employees", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success(editing ? "Employee updated" : "Employee created");
      setDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/employees/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["employees"] });
      toast.success("Employee deleted");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setDeleteTarget(null),
  });

  const openForm = (employee: Employee | null) => {
    setEditing(employee);
    form.reset({ name: employee?.name ?? "", role: employee?.role ?? "", phone: employee?.phone ?? "" });
    setDialogOpen(true);
  };

  const rows = employees.filter((e) => e.name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <div>
      <MasterHeading title="Employees" addLabel="Add Employee" onAdd={() => openForm(null)} />
      <PanelHeading title="All employees" count={isLoading ? undefined : rows.length}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name..." />
      </PanelHeading>
      <ListState loading={isLoading} empty={rows.length === 0} title="No employees found"
        hint={search ? "Try a different name" : "Use Add Employee to add the first one"}>
        <RowsTable cardsBelow={560}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Phone</th>
              <th>Joined</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <Cell label="Name" className="break-words font-semibold">{e.name}</Cell>
                <Cell label="Role" className="break-words">{e.role}</Cell>
                <Cell label="Phone" className="whitespace-nowrap tabular-nums">{e.phone || "—"}</Cell>
                <Cell label="Joined" className="whitespace-nowrap tabular-nums">{formatDate(e.joinedAt)}</Cell>
                <td><RowActions name={e.name} onEdit={() => openForm(e)} onDelete={() => setDeleteTarget(e)} /></td>
              </tr>
            ))}
          </tbody>
        </RowsTable>
      </ListState>

      <FormDialog title={editing ? "Edit Employee" : "Add Employee"} open={dialogOpen} onOpenChange={setDialogOpen} form={form}
        onSave={(v) => saveMutation.mutate(v)} saving={saveMutation.isPending} saveLabel={editing ? "Save Changes" : "Add Employee"}>
        <TextField form={form} name="name" label="Name *" />
        <TextField form={form} name="role" label="Role *" placeholder="Goldsmith/Manager/Sales" />
        <TextField form={form} name="phone" label="Phone" type="tel" />
      </FormDialog>

      <DeleteDialog title="Delete Employee" open={!!deleteTarget} onClose={() => setDeleteTarget(null)}
        onDelete={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} deleting={deleteMutation.isPending}>
        Delete <strong>{deleteTarget?.name}</strong>? This cannot be undone.
      </DeleteDialog>
    </div>
  );
}
