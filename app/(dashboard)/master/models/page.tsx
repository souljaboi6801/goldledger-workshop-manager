"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, Pencil, Trash2, Box, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Input, inputClassName } from "@/components/ui/input";
import { DecimalInput } from "@/components/ui/decimal-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { GoldModel } from "@/types";
import { KARAT_OPTIONS } from "@/types";

const modelSchema = z.object({
  code: z.string().min(1, "Code required"),
  name: z.string().min(1, "Name required"),
  karat: z.string().min(1, "Karat required"),
  makingChargePercent: z.number().min(0).max(100),
  weightRange: z.string().optional(),
});

type ModelForm = z.infer<typeof modelSchema>;

export default function ModelsPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingModel, setEditingModel] = useState<GoldModel | null>(null);

  const form = useForm<ModelForm>({
    resolver: zodResolver(modelSchema),
    defaultValues: { code: "", name: "", karat: "22K", makingChargePercent: 10, weightRange: "" },
  });

  const { data: models, isLoading } = useQuery({
    queryKey: ["models"],
    queryFn: async () => {
      const res = await fetch("/api/models");
      return (await res.json()).data as GoldModel[];
    },
  });

  const createMutation = useMutation({
    mutationFn: async (data: ModelForm) => {
      const res = await fetch("/api/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["models"] });
      toast.success("Model created");
      setDialogOpen(false);
      form.reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data }: { id: string; data: Partial<ModelForm> }) => {
      const res = await fetch(`/api/models/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["models"] });
      toast.success("Model updated");
      setDialogOpen(false);
      setEditingModel(null);
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const res = await fetch(`/api/models/${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["models"] });
      toast.success("Model deleted");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const openCreate = () => {
    setEditingModel(null);
    form.reset({ code: "", name: "", karat: "22K", makingChargePercent: 10, weightRange: "" });
    setDialogOpen(true);
  };

  const openEdit = (model: GoldModel) => {
    setEditingModel(model);
    form.reset({
      code: model.code,
      name: model.name,
      karat: model.karat,
      makingChargePercent: model.makingChargePercent,
      weightRange: model.weightRange ?? "",
    });
    setDialogOpen(true);
  };

  const onSubmit = (values: ModelForm) => {
    if (editingModel) {
      updateMutation.mutate({ id: editingModel.id, data: values });
    } else {
      createMutation.mutate(values);
    }
  };

  const columns: ColumnDef<GoldModel>[] = [
    { accessorKey: "code", header: "Code" },
    { accessorKey: "name", header: "Name" },
    { accessorKey: "karat", header: "Karat" },
    {
      accessorKey: "makingChargePercent",
      header: "Making Charge",
      cell: ({ row }) => `${row.original.makingChargePercent}%`,
    },
    { accessorKey: "weightRange", header: "Weight Range", cell: ({ row }) => row.original.weightRange ?? "—" },
    {
      id: "actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => openEdit(row.original)}>
            <Pencil className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => deleteMutation.mutate(row.original.id)}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <Box className="h-6 w-6 text-[#2d6a9f]" /> Models
          </h2>
          <p className="text-muted-foreground text-sm mt-1">Manage gold item models</p>
        </div>
        <Button onClick={openCreate} className="bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white">
          <Plus className="mr-2 h-4 w-4" /> Add Model
        </Button>
      </div>

      <DataTable columns={columns} data={models ?? []} searchKey="name" isLoading={isLoading} />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editingModel ? "Edit Model" : "Add Model"}</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <FormField
                  control={form.control}
                  name="code"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Code *</FormLabel>
                      <FormControl><Input placeholder="e.g. RNG001" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="karat"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Karat *</FormLabel>
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                        </FormControl>
                        <SelectContent>
                          {KARAT_OPTIONS.map((k) => (
                            <SelectItem key={k} value={k}>{k}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem className="col-span-2">
                      <FormLabel>Name *</FormLabel>
                      <FormControl><Input placeholder="e.g. Gold Ring" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="makingChargePercent"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Making Charge %</FormLabel>
                      <FormControl>
                        <DecimalInput
                          className={inputClassName}
                          placeholder="0"
                          value={field.value}
                          onChange={(n) => field.onChange(n)}
                        />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="weightRange"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Weight Range</FormLabel>
                      <FormControl><Input placeholder="e.g. 5-10g" {...field} /></FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
              </div>
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button
                  type="submit"
                  className="bg-[#2d6a9f] hover:bg-[#1e4f7a] text-white"
                  disabled={createMutation.isPending || updateMutation.isPending}
                >
                  {(createMutation.isPending || updateMutation.isPending) && (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  )}
                  {editingModel ? "Update" : "Create"}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
