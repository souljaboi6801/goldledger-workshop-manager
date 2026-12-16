"use client";

import { useState } from "react";
import { Check, Loader2, Pencil, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useIsDemo } from "@/lib/use-is-demo";
import { cn } from "@/lib/utils";

const bubbleClass = "rounded-md bg-muted px-4 py-3 text-[15px] leading-relaxed text-foreground";

/**
 * Preview of the WhatsApp message before sending. Dialog chrome is in English;
 * the message content itself stays in Tamil. For a single customer the message
 * can be edited before sending; bulk sends are personalized per-customer and
 * are not editable.
 */
export function WhatsAppPreviewDialog({
  open, onOpenChange, message, loading = false, sending = false, bulk = false, bulkCount, note, onSend,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  message: string;
  loading?: boolean;
  sending?: boolean;
  /** True when previewing a bulk send (editing disabled). */
  bulk?: boolean;
  /** Number of recipients (bulk send). */
  bulkCount?: number;
  /** Who will not get a message, and why. */
  note?: string;
  /** Receives the possibly-edited message for a single send (undefined for bulk). */
  onSend: (customMessage?: string) => void;
}) {
  const [isEditingMessage, setIsEditingMessage] = useState(false);
  const [editableMessage, setEditableMessage] = useState(message);

  // Reset the editable copy + edit mode whenever a new preview message arrives.
  // (Adjusting state during render is React's recommended alternative to an effect.)
  const [prevMessage, setPrevMessage] = useState(message);
  if (message !== prevMessage) {
    setPrevMessage(message);
    setEditableMessage(message);
    setIsEditingMessage(false);
  }

  const isDemo = useIsDemo();
  const canEdit = !bulk;
  const recipientCount = bulk ? (bulkCount ?? 0) : 1;

  const handleSend = () => {
    onSend(canEdit ? editableMessage : undefined);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader>
          <DialogTitle>Preview Before Sending</DialogTitle>
        </DialogHeader>

        {!loading && (
          <p className="text-[15px]">
            {recipientCount} customer{recipientCount === 1 ? "" : "s"} {isDemo ? "would" : "will"} receive similar messages with their own order details.
          </p>
        )}
        {!loading && isDemo && <p className="rounded-md bg-gold-soft px-4 py-2.5 text-[15px] font-medium">Demo mode: this is a preview only, nothing is sent.</p>}
        {!loading && note && <p className="text-[15px] text-muted-foreground">{note}</p>}

        {loading ? (
          <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin" /></div>
        ) : canEdit && isEditingMessage ? (
          <div>
            <textarea
              aria-label="Message"
              value={editableMessage}
              onChange={(e) => setEditableMessage(e.target.value)}
              className={cn(bubbleClass, "h-[45vh] w-full resize-y border border-input outline-none focus-visible:ring-2 focus-visible:ring-ring")}
            />
            <p className="mt-1 text-sm text-muted-foreground">
              You can edit this message before sending. Changes apply only to this send.
            </p>
          </div>
        ) : (
          <div tabIndex={0} role="region" aria-label="Message" className={cn(bubbleClass, "max-h-[50vh] overflow-y-auto whitespace-pre-line outline-none focus-visible:ring-2 focus-visible:ring-ring")}>{editableMessage || "—"}</div>
        )}

        {canEdit && !loading && (
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={() => setIsEditingMessage(!isEditingMessage)}>
              {isEditingMessage ? <Check /> : <Pencil />} {isEditingMessage ? "Done" : "Edit message"}
            </Button>
            {isEditingMessage && (
              <Button type="button" variant="ghost" onClick={() => setEditableMessage(message)}>Reset to original</Button>
            )}
          </div>
        )}
        {bulk && !loading && (
          <p className="text-sm text-muted-foreground">
            Editing not available for bulk send. Each message is personalized automatically.
          </p>
        )}

        <DialogFooter className="gap-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" onClick={handleSend} disabled={isDemo || sending || loading || recipientCount === 0}>
            {sending ? <Loader2 className="animate-spin" /> : <Send />} Send
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
