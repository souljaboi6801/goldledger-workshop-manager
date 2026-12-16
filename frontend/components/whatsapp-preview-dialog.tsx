"use client";

import { useState } from "react";
import { Loader2, Send, Pencil } from "lucide-react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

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
          <p style={{ fontSize: "13px", color: "#475569", margin: "0 0 4px 0" }}>
            {recipientCount} customer{recipientCount === 1 ? "" : "s"} will receive similar messages with their own order details.
          </p>
        )}
        {!loading && note && (
          <p style={{ fontSize: "12px", color: "#b45309", margin: 0 }}>{note}</p>
        )}

        <div style={{ maxHeight: "55vh", overflowY: "auto" }}>
          {loading ? (
            <div style={{ display: "flex", justifyContent: "center", padding: "32px" }}>
              <Loader2 size={20} className="animate-spin" />
            </div>
          ) : (
            <div style={{ position: "relative" }}>
              {canEdit && (
                <button
                  type="button"
                  onClick={() => setIsEditingMessage(!isEditingMessage)}
                  style={{
                    position: "absolute",
                    top: "8px",
                    right: "8px",
                    background: "white",
                    border: "1px solid #e2e8f0",
                    borderRadius: "6px",
                    padding: "4px 10px",
                    fontSize: "11px",
                    color: "var(--c-primary)",
                    display: "flex",
                    alignItems: "center",
                    gap: "4px",
                    cursor: "pointer",
                    zIndex: 10,
                  }}
                >
                  <Pencil size={12} />
                  {isEditingMessage ? "Done" : "Edit"}
                </button>
              )}

              {canEdit && isEditingMessage ? (
                <textarea
                  value={editableMessage}
                  onChange={(e) => setEditableMessage(e.target.value)}
                  style={{
                    width: "100%",
                    minHeight: "320px",
                    background: "#dcf8c6",
                    border: "1px solid #b8e6a0",
                    borderRadius: "8px",
                    padding: "12px 16px",
                    fontSize: "13px",
                    color: "#111b21",
                    fontFamily: "var(--font-sans)",
                    lineHeight: "1.6",
                    resize: "vertical",
                    outline: "none",
                  }}
                />
              ) : (
                <div style={{
                  background: "#dcf8c6",
                  borderRadius: "8px",
                  padding: "12px 16px",
                  fontSize: "13px",
                  color: "#111b21",
                  whiteSpace: "pre-line",
                  lineHeight: "1.6",
                  fontFamily: "var(--font-sans)",
                }}>
                  {editableMessage || "—"}
                </div>
              )}
            </div>
          )}

          {/* Edit-mode hint + reset link (single send only) */}
          {canEdit && isEditingMessage && (
            <div style={{ marginTop: "6px" }}>
              <p style={{ color: "#94a3b8", fontSize: "11px", margin: 0 }}>
                You can edit this message before sending. Changes apply only to this send.
              </p>
              <span
                onClick={() => setEditableMessage(message)}
                style={{
                  color: "var(--c-primary)", fontSize: "11px", textDecoration: "underline",
                  cursor: "pointer", display: "inline-block", marginTop: "4px",
                }}
              >
                Reset to Original
              </span>
            </div>
          )}

          {/* Bulk: editing disabled note */}
          {bulk && !loading && (
            <p style={{ color: "#94a3b8", fontSize: "12px", fontStyle: "italic", marginTop: "6px" }}>
              Editing not available for bulk send - each message is personalized automatically
            </p>
          )}
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            style={{
              background: "white", color: "#475569", border: "1px solid #e2e8f0",
              height: "36px", padding: "0 16px", borderRadius: "6px",
              fontSize: "13px", fontWeight: 500, cursor: "pointer",
            }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleSend}
            disabled={sending || loading || recipientCount === 0}
            style={{
              background: "#25D366", color: "white", border: "none",
              height: "36px", padding: "0 18px", borderRadius: "6px",
              fontSize: "13px", fontWeight: 600,
              cursor: sending || loading || recipientCount === 0 ? "not-allowed" : "pointer",
              display: "inline-flex", alignItems: "center", gap: "6px",
            }}
          >
            {sending ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
            Send
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
