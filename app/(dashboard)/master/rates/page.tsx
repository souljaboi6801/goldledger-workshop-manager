"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Plus, TrendingUp, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/data-table";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatCurrency, formatDate } from "@/lib/utils";
import { KARAT_OPTIONS } from "@/types";
import type { GoldRate } from "@/types";

const rateSchema = z.object({
  karat: z.string().min(1),
  ratePerGram: z.number().positive("Rate must be positive"),
});

type RateForm = z.infer<typeof rateSchema>;

export default function RatesPage() {
  const queryClient = useQueryClient();
  const [dialogOpen, setDialogOpen] = useState(false);

  const form = useForm<RateForm>({
    resolver: zodResolver(rateSchema),
    defaultValues: { karat: "22K", ratePerGram: 0 },
  });

  const { data: rates, isLoading } = useQuery({
    queryKey: ["rates"],
    queryFn: async () => {
      const res = await fetch("/api/rates");
      return (await res.json()).data as GoldRate[];
    },
  });

  const latestByKarat = KARAT_OPTIONS.map((k) => {
    const kRates = (rates ?? []).filter((r) => r.karat === k);
    return kRates.length > 0
      ? kRates.reduce((a, b) => (new Date(a.updatedAt) > new Date(b.updatedAt) ? a : b))
      : null;
  }).filter(Boolean) as GoldRate[];

  const createMutation = useMutation({
    mutationFn: async (data: RateForm) => {
      const res = await fetch("/api/rates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!res.ok) throw new Error((await res.json()).error);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["rates"] });
      toast.success("Rate updated");
      setDialogOpen(false);
      form.reset();
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const columns: ColumnDef<GoldRate>[] = [
    { accessorKey: "karat", header: "Karat" },
    {
      accessorKey: "ratePerGram",
      header: "Rate / Gram",
      cell: ({ row }) => formatCurrency(row.original.ratePerGram),
    },
    {
      accessorKey: "updatedAt",
      header: "Updated At",
      cell: ({ row }) => formatDate(row.original.updatedAt),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold flex items-center gap-2">
            <TrendingUp className="h-6 w-6 text-[#B8860B]" /> Gold Rates
          </h2>
          <p className="text-muted-foreground text-sm mt-1">Update and track gold rates</p>
        </div>
        <Button onClick={() => setDialogOpen(true)} className="bg-[#B8860B] hover:bg-[#8B6914] text-white">
          <Plus className="mr-2 h-4 w-4" /> Update Rate
        </Button>
      </div>

      {/* Current Rates */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        {KARAT_OPTIONS.map((karat) => {
          const latest = latestByKarat.find((r) => r.karat === karat);
          return (
            <Card key={karat}>
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">{karat}</CardTitle>
              </CardHeader>
              <CardContent>
                <p className="text-xl font-bold text-[#B8860B]">
                  {latest ? formatCurrency(latest.ratePerGram) : "—"}
                </p>
                <p className="text-xs text-muted-foreground">per gram</p>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <DataTable columns={columns} data={rates ?? []} isLoading={isLoading} />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Update Gold Rate</DialogTitle>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={form.handleSubmit((v) => createMutation.mutate(v))} className="space-y-4">
              <FormField control={form.control} name="karat" render={({ field }) => (
                <FormItem>
                  <FormLabel>Karat *</FormLabel>
                  <Select onValueChange={field.onChange} defaultValue={field.value}>
                    <FormControl><SelectTrigger><SelectValue /></SelectTrigger></FormControl>
                    <SelectContent>
                      {KARAT_OPTIONS.map((k) => <SelectItem key={k} value={k}>{k}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )} />
              <FormField control={form.control} name="ratePerGram" render={({ field }) => (
                <FormItem>
                  <FormLabel>Rate per Gram (₹) *</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      step="0.01"
                      {...field}
                      onChange={(e) => field.onChange(parseFloat(e.target.value) || 0)}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )} />
              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
                <Button type="submit" className="bg-[#B8860B] hover:bg-[#8B6914] text-white" disabled={createMutation.isPending}>
                  {createMutation.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                  Save Rate
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
