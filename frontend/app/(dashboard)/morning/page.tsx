"use client";

export const dynamic = "force-dynamic";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Loader2, Send, Sunrise } from "lucide-react";
import { toast } from "sonner";
import { apiFetch, readError } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import { useIsDemo } from "@/lib/use-is-demo";

/* Same shapes as backend/app/ai/morning.py (status_of). */
interface Reminder { customer_id: string; name: string; due_grams: string; text: string }
interface Loss {
  bill_no: string; model: string; employee: string; wastage_grams: string; loss_percent: string;
  normal_range: { from_percent: string; to_percent: string };
}
interface Sent { customer_id: string; name: string; result: string }
interface Morning {
  status: "none" | "waiting" | "done"; day?: string; summary_text?: string; loss_text?: string;
  losses?: Loss[]; reminders?: Reminder[]; sent?: Sent[];
}

const RESULT: Record<string, string> = {
  sent: "Sent", demo: "Demo: not sent", blocked: "Not on the allowed list", skipped: "No phone",
  failed: "Failed",
};

async function call(path: string, init?: RequestInit): Promise<Morning> {
  const res = await apiFetch(path, init);
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as Morning;
}

export default function MorningPage() {
  const qc = useQueryClient();
  const isDemo = useIsDemo();
  const { data, isLoading } = useQuery({ queryKey: ["morning"], queryFn: () => call("/morning") });
  const run = useMutation({
    mutationFn: () => call("/morning/run", { method: "POST" }),
    onSuccess: (m) => qc.setQueryData(["morning"], m),
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div className="mx-auto max-w-4xl">
      <h1 className="mb-1 text-[32px] font-semibold leading-tight">Morning report</h1>
      <p className="mb-6 text-muted-foreground">
        Made at 8:00 each morning. Numbers come from the ledger; the AI only writes the words.
        Reminders go out only after you approve them.
      </p>
      {isLoading ? (
        <Loader2 className="animate-spin text-muted-foreground" />
      ) : !data || data.status === "none" ? (
        <div className="rounded-xl border border-border p-8 text-center">
          <Sunrise className="mx-auto mb-3 size-8 text-primary" />
          <p className="mb-4">No report yet today.</p>
          <Button onClick={() => run.mutate()} disabled={run.isPending}>
            {run.isPending ? <Loader2 className="animate-spin" /> : <Sunrise />} Make today&apos;s report
          </Button>
        </div>
      ) : (
        <Report data={data} isDemo={isDemo} />
      )}
    </div>
  );
}

function Report({ data, isDemo }: { data: Morning; isDemo: boolean }) {
  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-border p-5">
        <h2 className="mb-2 text-xl font-semibold">Summary · {data.day}</h2>
        <p className="whitespace-pre-line leading-relaxed">{data.summary_text}</p>
      </section>
      <section className="rounded-xl border border-border p-5">
        <h2 className="mb-2 flex items-center gap-2 text-xl font-semibold">
          {data.losses?.length ? <AlertTriangle className="size-5 text-amber-600" /> : null} Loss check
        </h2>
        <p className="whitespace-pre-line leading-relaxed">{data.loss_text}</p>
        {!!data.losses?.length && (
          <ul className="mt-3 space-y-1 text-sm text-muted-foreground">
            {data.losses.map((l) => (
              <li key={l.bill_no} className="tabular-nums">
                Bill {l.bill_no} · {l.model} · {l.employee}: {l.wastage_grams} g ({l.loss_percent}%),
                usual {l.normal_range.from_percent}–{l.normal_range.to_percent}%
              </li>
            ))}
          </ul>
        )}
      </section>
      {data.status === "waiting" ? (
        <Approval reminders={data.reminders ?? []} isDemo={isDemo} />
      ) : (
        <Done sent={data.sent ?? []} />
      )}
    </div>
  );
}

function Approval({ reminders, isDemo }: { reminders: Reminder[]; isDemo: boolean }) {
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(reminders.map((r) => r.customer_id)));
  const [texts, setTexts] = useState<Record<string, string>>({});
  const decide = useMutation({
    mutationFn: () =>
      call("/morning/decide", {
        method: "POST",
        body: JSON.stringify({ send: [...chosen], texts }),
      }),
    onSuccess: (m) => {
      qc.setQueryData(["morning"], m);
      toast.success(isDemo ? "Approved. Demo mode: nothing was sent." : "Reminders approved.");
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const toggle = (id: string) =>
    setChosen((old) => {
      const next = new Set(old);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  return (
    <section className="rounded-xl border border-border p-5">
      <h2 className="mb-1 text-xl font-semibold">Due reminders · {reminders.length}</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Tick the ones to send and change any text. Nothing is sent until you approve.
        {isDemo && " Demo mode: approving shows the result, but no message is sent."}
      </p>
      {reminders.length === 0 && <p>Nobody needs a reminder today.</p>}
      <div className="space-y-4">
        {reminders.map((r) => (
          <div key={r.customer_id} className="rounded-lg border border-border p-3">
            <label className="mb-2 flex items-center gap-2 font-medium">
              <Checkbox checked={chosen.has(r.customer_id)} onCheckedChange={() => toggle(r.customer_id)} />
              {r.name} <span className="tabular-nums text-muted-foreground">· owes {r.due_grams} g</span>
            </label>
            <Textarea
              aria-label={`Reminder for ${r.name}`}
              rows={6}
              value={texts[r.customer_id] ?? r.text}
              onChange={(e) => setTexts((t) => ({ ...t, [r.customer_id]: e.target.value }))}
              disabled={!chosen.has(r.customer_id)}
            />
          </div>
        ))}
      </div>
      <Button className="mt-4" onClick={() => decide.mutate()} disabled={decide.isPending}>
        {decide.isPending ? <Loader2 className="animate-spin" /> : <Send />}
        {chosen.size ? `Approve and send ${chosen.size}` : "Approve, send none"}
      </Button>
    </section>
  );
}

function Done({ sent }: { sent: Sent[] }) {
  return (
    <section className="rounded-xl border border-border p-5">
      <h2 className="mb-2 flex items-center gap-2 text-xl font-semibold">
        <CheckCircle2 className="size-5 text-primary" /> Approved
      </h2>
      {sent.length === 0 ? (
        <p>No reminders were sent today.</p>
      ) : (
        <ul className="space-y-1">
          {sent.map((s) => (
            <li key={s.customer_id}>
              {s.name}: <span className="text-muted-foreground">{RESULT[s.result] ?? s.result}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
