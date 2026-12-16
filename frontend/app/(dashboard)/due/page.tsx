"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { format } from "date-fns";
import { Loader2, MessageSquare } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useBulkAlert } from "@/components/bulk-alert";
import { Cell, ListState, PanelHeading, RowsTable, SearchBox, dueTone } from "@/components/screen-parts";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";
import { apiFetch } from "@/lib/api";
import { cn } from "@/lib/utils";
import { sendAlert } from "@/lib/whatsapp-result";

interface Customer { id: string; name: string; phone: string | null; totalDue: number }
interface OrderDate { customerId: string; recDate: string }

export default function DuePage() {
  const [search, setSearch] = useState("");
  const [target, setTarget] = useState<Customer | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const bulkAlert = useBulkAlert();

  // The customer's own total is the live due, the same number the Dashboard shows
  const { data: customers = [], isLoading } = useQuery({
    queryKey: ["customers-all"],
    queryFn: async () => {
      const res = await apiFetch("/customers?pageSize=500");
      return (await res.json()).data as Customer[];
    },
  });
  const { data: orders = [] } = useQuery({
    queryKey: ["orders", "due-page"],
    queryFn: async () => {
      const res = await apiFetch("/orders");
      return (await res.json()).data as OrderDate[];
    },
  });

  const due = customers.filter((c) => c.totalDue > 0).sort((a, b) => b.totalDue - a.totalDue);
  const total = due.reduce((s, c) => s + c.totalDue, 0);
  const rows = due.filter((c) => c.name.toLowerCase().includes(search.trim().toLowerCase()));

  const openPreview = async (customer: Customer) => {
    setMessage("");
    setTarget(customer);
    try {
      setMessage((await sendAlert<{ message: string }>({ customerId: customer.id, preview: true })).message);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build preview");
      setTarget(null);
    }
  };

  const send = async (customMessage?: string) => {
    if (!target) return;
    setSending(true);
    try {
      const { skipped } = await sendAlert<{ skipped?: boolean }>({ customerId: target.id, customMessage });
      if (skipped) toast.error(`${target.name} has no phone number on file`);
      else toast.success(`Alert sent to ${target.name}`);
      setTarget(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <h1 className="mb-5 text-[32px] font-semibold leading-tight">Due Customers</h1>
      <div className="mb-8">
        <p className="text-[17px] font-medium text-muted-foreground">
          {due.length} customer{due.length !== 1 ? "s" : ""} with pending dues
        </p>
        <p className={cn("text-[52px] font-semibold leading-[1.1] tabular-nums", dueTone(total))}>{total.toFixed(3)} g</p>
      </div>

      <PanelHeading title="Customers" count={rows.length}>
        <SearchBox value={search} onChange={setSearch} placeholder="Search customers..." />
        <Button onClick={bulkAlert.openPreview} disabled={bulkAlert.busy || due.length === 0}>
          {bulkAlert.busy ? <Loader2 className="animate-spin" /> : <MessageSquare />} Send All Reminders
        </Button>
      </PanelHeading>
      <ListState
        loading={isLoading}
        empty={rows.length === 0}
        title={search ? "No customers found" : "No customer owes the shop"}
        hint={search ? "Try a different name" : undefined}
      >
        <RowsTable cardsBelow={720}>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th className="num">Orders</th>
              <th className="num">Total Due</th>
              <th className="after-num">Last Order</th>
              <th><span className="sr-only">Reminder</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const dates = orders.filter((o) => o.customerId === c.id).map((o) => o.recDate).sort();
              return (
                <tr key={c.id}>
                  <Cell label="Customer" className="font-medium">{c.name}</Cell>
                  <Cell label="Phone" className="tabular-nums">{c.phone || "No phone"}</Cell>
                  <Cell label="Orders" num>{dates.length}</Cell>
                  <Cell label="Total Due" num className="font-semibold text-gold">{c.totalDue.toFixed(3)} g</Cell>
                  <Cell label="Last Order" className="after-num tabular-nums">
                    {dates.length ? format(new Date(dates[dates.length - 1]), "dd/MM/yy") : "—"}
                  </Cell>
                  <td className="text-right">
                    <Button variant="outline" onClick={() => openPreview(c)} disabled={!c.phone}><MessageSquare /> WhatsApp</Button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </RowsTable>
      </ListState>

      <WhatsAppPreviewDialog
        open={!!target}
        onOpenChange={(open) => !open && setTarget(null)}
        message={message}
        loading={!!target && !message}
        sending={sending}
        onSend={send}
      />
      {bulkAlert.dialog}
    </div>
  );
}
