import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { DEMO_COOKIE, GITHUB_URL } from "@/lib/demo";

export const metadata: Metadata = {
  title: "About this project | GoldLedger",
  description: "Why I built GoldLedger, what I changed in the rebuild, and what is in the demo.",
};

const focus = "rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const DECISIONS_URL = `${GITHUB_URL}/blob/main/docs/decisions.md`;

const BUILT_WITH = [
  ["Screens", "Next.js, React, TypeScript, Tailwind CSS"],
  ["Backend", "Python, FastAPI, SQLAlchemy"],
  ["Database and login", "Supabase (Postgres and Auth)"],
  ["Messages", "WhatsApp through Twilio, email through Resend"],
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="text-2xl font-semibold leading-tight">{title}</h2>
      <div className="mt-3 space-y-4">{children}</div>
    </section>
  );
}

function Outside({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href} target="_blank" rel="noreferrer"
      className={`inline-flex min-h-11 items-center gap-1.5 font-medium underline underline-offset-4 ${focus}`}
    >
      {children} <ExternalLink className="h-4 w-4" aria-hidden />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/** Open to everybody, with or without a demo visit. */
export default async function AboutPage() {
  const inDemo = (await cookies()).has(DEMO_COOKIE);

  return (
    <div className="min-h-dvh">
      <header className="bg-brand text-white">
        <div className="mx-auto flex max-w-[720px] flex-wrap items-center justify-between gap-x-6 px-6 py-3">
          <span className="text-xl font-semibold">GoldLedger</span>
          <Link
            href={inDemo ? "/" : "/login"}
            className="inline-flex min-h-11 items-center gap-2 rounded-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-gold-bright"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden /> {inDemo ? "Back to the demo" : "Back to login"}
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-[720px] px-6 pb-20 pt-12 text-[17px] leading-relaxed">
        <h1 className="text-[34px] font-semibold leading-tight sm:text-[42px]">
          I built this app for a gold workshop, then rebuilt it properly
        </h1>
        <p className="mt-5 text-muted-foreground">
          A gold workshop takes in a customer&apos;s gold, makes the jewellery and gives it back. Every gram has
          to be accounted for on the way. GoldLedger follows each order from receiving to delivery, works out
          who owes gold to whom, prints the bill and writes the WhatsApp reminder.
        </p>

        <Section title="Where it started">
          <p>
            I built the first version for a real gold workshop, and it was used there every day. The staff could see
            where each order was and how much gold each customer still owed.
          </p>
          <p>
            I had built it quickly and without automated tests. When a wrong decimal means missing gold, I
            wanted to be able to prove that the numbers are right.
          </p>
        </Section>

        <Section title="What I changed in the rebuild">
          <p>
            I kept the workshop&apos;s rules and moved the backend to Python. While doing that, I compared the results
            with the first version step by step, so I could tell a bug from a rule.
          </p>
          <ul className="list-disc space-y-2 pl-5 marker:text-gold">
            <li>More than 390 automated tests cover weights, dues, bills and login.</li>
            <li>Weights are always rounded down, so 2.8876 g becomes 2.88 g, as the workshop does it.</li>
            <li>A bill changes in one step or not at all, even when two people work on it at once.</li>
            <li>Admin login needs a password and an emailed code, both checked on the server.</li>
            <li>Every screen has a new design that works on phones and in dark mode.</li>
          </ul>
        </Section>

        <Section title="What is in this demo">
          <p>
            Demo Jewellery Works is not a real shop. Its customers, phone numbers and orders are generated, and
            nothing here comes from the real workshop. You can change anything: the data goes back to the
            start every night. WhatsApp messages are shown as a preview and never sent.
          </p>
        </Section>

        <Section title="What comes next">
          <p>
            I am planning an assistant that answers questions about the ledger and prepares new orders by chat
            or voice. It will explain the numbers but never calculate them. That stays in the tested Python code.
          </p>
        </Section>

        <Section title="Built with">
          <dl className="divide-y border-y">
            {BUILT_WITH.map(([what, tools]) => (
              <div key={what} className="grid gap-x-6 py-3 sm:grid-cols-[200px_1fr]">
                <dt className="text-muted-foreground">{what}</dt>
                <dd className="font-medium">{tools}</dd>
              </div>
            ))}
          </dl>
        </Section>

        <Section title="Look inside">
          <div className="flex flex-wrap gap-x-8">
            <Outside href={GITHUB_URL}>Code on GitHub</Outside>
            <Outside href={DECISIONS_URL}>Why I chose what I chose</Outside>
          </div>
        </Section>
      </main>
    </div>
  );
}
