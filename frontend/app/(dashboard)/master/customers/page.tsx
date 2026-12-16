"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "@/lib/zod";
import { MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { alertedToday, timeAgo, useCustomerAlert } from "@/components/customer-alert";
import { DeleteDialog, FormDialog, MasterHeading, RowActions, TextField } from "@/components/master-parts";
import { Cell, DueCell, ListState, PanelHeading, RowsTable, SearchBox } from "@/components/screen-parts";
import { apiFetch, readError } from "@/lib/api";
import { formatDate } from "@/lib/utils";
import type { Customer } from "@/types";

const customerSchema = z.object({
  name: z.string().min(1, "Name required"),
  phone: z.string().optional(),
  city: z.string().optional(),
  address: z.string().optional(),
});
type CustomerForm = z.infer<typeof customerSchema>;

export default function CustomersPage() {
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const alert = useCustomerAlert();

  const form = useForm<CustomerForm>({
    resolver: zodResolver(customerSchema),
    defaultValues: { name: "", phone: "", city: "", address: "" },
  });

  const { data: customers = [], isLoading } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=500");
      return (await res.json()).data as Customer[];
    },
  });

  const saveMutation = useMutation({
    mutationFn: async (data: CustomerForm) => {
      const res = await apiFetch(editing ? `/customers/${editing.id}` : "/customers", {
        method: editing ? "PATCH" : "POST",
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success(editing ? "Customer updated" : "Customer added successfully");
      setDialogOpen(false);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await apiFetch(`/customers/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error(await readError(res));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["customers"] });
      toast.success("Customer deleted");
    },
    onError: (e: Error) => toast.error(e.message),
    onSettled: () => setDeleteTarget(null),
  });

  const openForm = (customer: Customer | null) => {
    setEditing(customer);
    form.reset({
      name: customer?.name ?? "",
      phone: customer?.phone ?? "",
      city: customer?.city ?? "",
      address: customer?.address ?? "",
    });
    setDialogOpen(true);
  };

  const q = search.trim().toLowerCase();
  const rows = customers.filter((c) =>
    [c.name, c.phone, c.customerCode].some((v) => (v ?? "").toLowerCase().includes(q)));

  return (
    <div>
      <MasterHeading title="Customers" addLabel="Add Customer" onAdd={() => openForm(null)} />
      <PanelHeading title="All customers" count={isLoading ? undefined : rows.length}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search by name, phone or ID..." className="sm:w-72" />
      </PanelHeading>
      <ListState loading={isLoading} empty={rows.length === 0} title="No customers found"
        hint={search ? "Try a different search" : "Use Add Customer to add the first one"}>
        <RowsTable cardsBelow={940}>
          <thead>
            <tr>
              <th>Customer ID</th>
              <th>Name</th>
              <th>Phone</th>
              <th>City</th>
              <th className="num">Total Due</th>
              <th className="after-num">Last Alert</th>
              <th>Joined</th>
              <th><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <tr key={c.id}>
                <Cell label="Customer ID" className="tabular-nums">{c.customerCode ?? "—"}</Cell>
                <Cell label="Name" className="break-words font-semibold">{c.name}</Cell>
                <Cell label="Phone" className="whitespace-nowrap tabular-nums">{c.phone || <span className="text-muted-foreground">No phone</span>}</Cell>
                <Cell label="City" className="break-words">{c.city || "—"}</Cell>
                <DueCell label="Total Due" due={c.totalDue ?? 0} />
                <Cell label="Last Alert" className="after-num whitespace-nowrap">
                  {c.lastWhatsAppAlertAt
                    ? <span className={alertedToday(c.lastWhatsAppAlertAt) ? "font-medium" : "text-muted-foreground"}>Alerted {timeAgo(c.lastWhatsAppAlertAt)}</span>
                    : <span className="text-muted-foreground">No alerts sent</span>}
                </Cell>
                <Cell label="Joined" className="whitespace-nowrap tabular-nums">{formatDate(c.createdAt)}</Cell>
                <td>
                  <div className="flex flex-wrap items-center justify-end gap-x-1">
                    {(c.totalDue ?? 0) > 0 && (
                      <Button variant="outline" disabled={!c.phone} onClick={() => alert.openPreview(c)}><MessageSquare /> WhatsApp</Button>
                    )}
                    <RowActions name={c.name} onEdit={() => openForm(c)} onDelete={() => setDeleteTarget(c)} />
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </RowsTable>
      </ListState>

      <FormDialog title={editing ? "Edit Customer" : "Add Customer"} open={dialogOpen} onOpenChange={setDialogOpen} form={form}
        onSave={(v) => saveMutation.mutate(v)} saving={saveMutation.isPending} saveLabel={editing ? "Save Changes" : "Add Customer"}>
        <TextField form={form} name="name" label="Name *" />
        <TextField form={form} name="phone" label="Phone" type="tel" hint="Needed only for WhatsApp messages" />
        <TextField form={form} name="city" label="City" />
        <TextField form={form} name="address" label="Address" />
      </FormDialog>

      <DeleteDialog title="Delete Customer" open={!!deleteTarget} onClose={() => setDeleteTarget(null)}
        onDelete={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)} deleting={deleteMutation.isPending}>
        Are you sure you want to delete <strong>{deleteTarget?.name}</strong>? All associated orders and due records
        will also be affected. This cannot be undone.
      </DeleteDialog>
      {alert.dialog}
    </div>
  );
}
