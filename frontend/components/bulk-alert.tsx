"use client";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { WhatsAppPreviewDialog } from "@/components/whatsapp-preview-dialog";
import { sendAlert, type BulkAlertPreview } from "@/lib/whatsapp-result";

/** Reminders to everyone who owes the shop: always a preview first, then Send. */
export function useBulkAlert() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<BulkAlertPreview | null>(null);
  const [sending, setSending] = useState(false);

  const openPreview = async () => {
    setPreview(null);
    setOpen(true);
    try {
      setPreview(await sendAlert<BulkAlertPreview>({ bulk: true, preview: true }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build preview");
      setOpen(false);
    }
  };

  const send = async () => {
    setSending(true);
    try {
      const { sent, failed } = await sendAlert<{ sent: number; failed: number }>({ bulk: true });
      setOpen(false);
      qc.invalidateQueries({ queryKey: ["customers"] });
      const text = `Sent ${sent} alerts (${failed} failed)`;
      if (failed > 0) toast.error(text);
      else toast.success(text);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to send alerts");
    } finally {
      setSending(false);
    }
  };

  const notes = [
    preview?.skipped.length ? `No phone number: ${preview.skipped.join(", ")}.` : "",
    preview?.blocked ? `${preview.blocked} not sent: this demo only messages the test number.` : "",
  ];

  const dialog = (
    <WhatsAppPreviewDialog
      open={open}
      onOpenChange={setOpen}
      message={preview?.preview ?? ""}
      loading={open && !preview}
      sending={sending}
      bulk
      bulkCount={preview?.count ?? 0}
      note={notes.filter(Boolean).join(" ")}
      onSend={send}
    />
  );

  return { openPreview, busy: sending || (open && !preview), dialog };
}
