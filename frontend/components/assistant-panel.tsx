"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare, RotateCcw, SendHorizontal, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { VoiceButton } from "@/components/voice-button";
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger,
} from "@/components/ui/sheet";
import {
  askAssistant, fillOrderForm, isReady, type OrderDraft, type Reply, type Source, type Turn,
} from "@/lib/assistant";

interface Message extends Turn {
  reply?: Reply;
  failed?: boolean;
}

const EXAMPLES = [
  "Ramesh Babu ku due evlo?",
  "How many bills are overdue right now?",
  "Nethu ethana bill delivery pannom?",
];

const TOOL_NAMES: Record<string, string> = {
  search_customer: "Customer search",
  get_customer_dues: "Customer dues",
  get_order: "Bill",
  list_orders: "Bills list",
  get_daily_summary: "Day summary",
  get_loss_report: "Loss report",
  create_order_draft: "Order draft",
};

/** The Shop Assistant, on every screen. It answers from the ledger and fills the order form. */
export function AssistantPanel() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [messages, busy]);

  const send = async (question: string) => {
    const said = question.trim();
    if (!said || busy) return;
    // Failed turns are shown, but never sent back to the model.
    const chat: Message[] = [...messages, { role: "user", text: said }];
    setMessages(chat);
    setText("");
    setBusy(true);
    try {
      const turns = chat.filter((m) => !m.failed).map(({ role, text }) => ({ role, text }));
      const reply = await askAssistant(turns);
      setMessages([...chat, { role: "assistant", text: reply.text || "…", reply }]);
    } catch (e) {
      const error = e instanceof Error ? e.message : "Something went wrong. Please try again.";
      setMessages([...chat.slice(0, -1), { ...chat[chat.length - 1], failed: true }, {
        role: "assistant", text: error, failed: true,
      }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          className="no-print fixed bottom-5 right-5 z-40 h-12 rounded-full px-5 shadow-lg"
          aria-label="Open the Shop Assistant"
        >
          <MessageSquare className="mr-2 h-5 w-5" /> Assistant
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        <SheetHeader className="border-b border-border px-5 py-4 text-left">
          <div className="flex items-center justify-between gap-2 pr-8">
            <SheetTitle>Shop Assistant</SheetTitle>
            {messages.length > 0 && (
              <Button variant="ghost" size="sm" onClick={() => setMessages([])} disabled={busy}>
                <RotateCcw className="mr-1.5 h-4 w-4" /> New chat
              </Button>
            )}
          </div>
          <SheetDescription>
            Numbers come from your ledger. It fills the order form, but never saves or sends.
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4" aria-live="polite">
          {messages.length === 0 && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Ask in English or Tanglish, for example:</p>
              {EXAMPLES.map((example) => (
                <button
                  key={example}
                  type="button"
                  onClick={() => send(example)}
                  className="block w-full rounded-lg border border-border px-3 py-2 text-left text-sm hover:bg-muted"
                >
                  {example}
                </button>
              ))}
            </div>
          )}
          {messages.map((message, i) => (
            <MessageBubble key={i} message={message} onFilled={() => setOpen(false)} />
          ))}
          {busy && <p className="text-sm text-muted-foreground">Looking it up…</p>}
          <div ref={endRef} />
        </div>

        <form
          className="flex items-end gap-2 border-t border-border px-5 py-4"
          onSubmit={(e) => { e.preventDefault(); send(text); }}
        >
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(text); }
            }}
            placeholder="Ask a question or describe a new order"
            aria-label="Message to the Shop Assistant"
            maxLength={2000}
            rows={2}
            className="min-h-0 resize-none"
          />
          <VoiceButton
            disabled={busy}
            onText={(heard) => setText((old) => (old.trim() ? `${old.trim()} ${heard}` : heard))}
          />
          <Button type="submit" size="icon" disabled={busy || !text.trim()} aria-label="Send">
            <SendHorizontal className="h-5 w-5" />
          </Button>
        </form>
      </SheetContent>
    </Sheet>
  );
}

function MessageBubble({ message, onFilled }: { message: Message; onFilled: () => void }) {
  if (message.role === "user") {
    return (
      <div className={`ml-8 rounded-lg bg-brand px-3 py-2 text-sm text-white ${message.failed ? "opacity-60" : ""}`}>
        {message.text}
      </div>
    );
  }
  if (message.failed) {
    return (
      <p className="flex items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
        <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" /> {message.text}
      </p>
    );
  }
  const reply = message.reply;
  return (
    <div className="mr-8 space-y-2">
      <p className="whitespace-pre-wrap rounded-lg bg-muted px-3 py-2 text-sm">{message.text}</p>
      {reply?.draft && <DraftCard draft={reply.draft} onFilled={onFilled} />}
      {reply && reply.sources.length > 0 && <Sources sources={reply.sources} />}
    </div>
  );
}

function DraftCard({ draft, onFilled }: { draft: OrderDraft; onFilled: () => void }) {
  const router = useRouter();
  const [filling, setFilling] = useState(false);
  const ready = isReady(draft);
  const touch = draft.phone_order
    ? "Phone order, no gold yet"
    : draft.touch_value
      ? `${draft.touch_type ?? "?"} touch ${draft.touch_value}${draft.touch_type === "purity" ? `, purity ${draft.custom_purity}` : ""}`
      : null;

  const fill = async () => {
    setFilling(true);
    try {
      await fillOrderForm(draft);
      onFilled();
      router.push("/orders");
      toast.success(
        draft.new_customer
          ? "Order form filled. Add the new customer, then the bill number, and click Submit."
          : "Order form filled. Add the bill number and click Submit.",
      );
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not fill the form");
    } finally {
      setFilling(false);
    }
  };

  return (
    <div className="rounded-lg border border-border p-3 text-sm">
      <p className="mb-2 font-semibold">Order draft</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">Customer</dt>
        <dd>{draft.customer?.name ?? (draft.new_customer ? `${draft.new_customer} (new — added in the form)` : "—")}</dd>
        {!draft.phone_order && (
          <>
            <dt className="text-muted-foreground">Weight</dt>
            <dd className="tabular-nums">{draft.weight ? `${draft.weight_grams} g` : "—"}</dd>
            <dt className="text-muted-foreground">Fineness</dt>
            <dd className="tabular-nums">{draft.fineness || "—"}</dd>
          </>
        )}
        {touch && (
          <>
            <dt className="text-muted-foreground">Touch</dt>
            <dd>{touch}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Delivery</dt>
        <dd className="tabular-nums">{draft.expected_delivery ?? "—"}</dd>
      </dl>
      <ul className="mt-2 space-y-1 border-t border-border pt-2">
        {draft.items.map((item, i) => (
          <li key={i}>
            {item.model_name ?? "Model?"}
            {item.length && ` · ${item.length} ${item.length_unit ?? ""}`}
            {item.seal && ` · ${item.seal}`}
            {item.clip && ` · ${item.clip}`}
            {item.final_weight > 0 && ` · ${item.final_weight} g wanted`}
          </li>
        ))}
      </ul>
      {!ready && (
        <div className="mt-2 rounded-md bg-gold-soft px-2 py-1.5 text-brand-deep">
          <p className="font-medium">Still needed before the form:</p>
          <ul className="list-disc pl-5">
            {[...draft.missing, ...draft.problems].map((point) => <li key={point}>{point}</li>)}
          </ul>
        </div>
      )}
      <Button className="mt-3 w-full" variant="gold" onClick={fill} disabled={!ready || filling}>
        Fill the order form
      </Button>
    </div>
  );
}

/** What the answer is built on: the records the tools returned. */
function Sources({ sources }: { sources: Source[] }) {
  return (
    <details className="text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none">Sources ({sources.length})</summary>
      <ul className="mt-1 space-y-1 pl-3">
        {sources.map((source, i) => (
          <li key={i}>
            <span className="font-medium text-foreground">{TOOL_NAMES[source.tool] ?? source.tool}</span>
            {summarize(source)}
          </li>
        ))}
      </ul>
    </details>
  );
}

function summarize(source: Source): string {
  const out = source.output as Record<string, unknown> | string | null;
  if (typeof out === "string") return ` · ${out}`;
  if (!out) return "";
  const names = (out.customers as { name: string }[] | undefined)?.map((c) => c.name);
  if (names) return ` · ${names.length ? names.join(", ") : "nobody found"}`;
  const bills = (out.bills as { bill_no: string }[] | undefined)?.map((b) => b.bill_no);
  if (bills) return ` · ${out.total_found} found${bills.length ? `: ${bills.join(", ")}` : ""}`;
  if (out.customer && typeof out.customer === "object" && "name" in out.customer) {
    return ` · ${(out.customer as { name: string }).name}`;
  }
  if (typeof out.day === "string") return ` · ${out.day}`;
  return "";
}
