"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";
import { sendAlert } from "@/lib/whatsapp-result";

export interface AlertCustomer { id: string; name: string; lastWhatsAppAlertAt?: string | Date | null }

export function timeAgo(date: string | Date): string {
  const minutes = Math.floor((Date.now() - new Date(date).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}
export const alertedToday = (date: string | Date) => Date.now() - new Date(date).getTime() < 24 * 3600000;

/** A reminder to one customer: always a preview first, then Send. */
export function useCustomerAlert() {
  const qc = useQueryClient();
  const [target, setTarget] = useState<AlertCustomer | null>(null);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  const openPreview = async (customer: AlertCustomer) => {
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
      if (skipped) {
        toast.error(`${target.name} has no phone number on file`);
      } else {
        toast.success(`Alert sent to ${target.name}`);
        qc.invalidateQueries({ queryKey: ["customers"] });
        qc.invalidateQueries({ queryKey: ["customers-all"] });
      }
      setTarget(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send");
    } finally {
      setSending(false);
    }
  };

  const last = target?.lastWhatsAppAlertAt;
  const dialog = (
    <WhatsAppPreviewDialog
      open={!!target}
      onOpenChange={(open) => !open && setTarget(null)}
      message={message}
      loading={!!target && !message}
      sending={sending}
      note={last && alertedToday(last) ? `${target.name} already got a reminder ${timeAgo(last)}.` : undefined}
      onSend={send}
    />
  );

  return { openPreview, dialog };
}
