"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Package, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { inputClassName } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { describeDue } from "@/lib/order-due";
import { cn } from "@/lib/utils";

/* The parts every work screen is built from, so they all look and behave the same. */

/** A field the user types in. Locked fields stay readable instead of fading out. */
export const fieldClass = cn(
  inputClassName,
  "min-w-0 disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100"
);
/** A field the app fills in. */
export const readOnlyClass = cn(fieldClass, "cursor-default bg-muted text-foreground");

/** Gold = the customer owes. Sapphire = the shop owes. */
export function dueTone(due: number): string {
  return { customer: "text-gold", shop: "text-sapphire", clear: "text-muted-foreground" }[describeDue(due).side];
}

/**
 * The steps an order goes through, joined in one line. `others` sit apart from the steps.
 */
export function StageTabs<T extends string>({ label, tabs, others = [], active, onChange }: {
  label: string; tabs: readonly { value: T; label: string }[]; others?: readonly { value: T; label: string }[];
  active: T; onChange: (value: T) => void;
}) {
  const tabButton = (tab: { value: T; label: string }, className: string) => (
    <button
      key={tab.value}
      type="button"
      aria-current={tab.value === active ? "page" : undefined}
      onClick={() => onChange(tab.value)}
      className={cn(
        "min-h-11 px-3 text-[15px] font-semibold outline-none transition-colors focus-visible:relative focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        tab.value === active ? "bg-primary text-primary-foreground" : "text-accent-foreground hover:bg-accent",
        className
      )}
    >
      {tab.label}
    </button>
  );
  return (
    <nav aria-label={label} className="mb-7 flex flex-col gap-2 md:flex-row md:gap-6">
      <div className="grid flex-1 grid-cols-6 gap-[3px] overflow-hidden rounded-md md:grid-cols-5">
        {tabs.map((tab, i) => tabButton(tab, cn(
          tab.value !== active && "bg-muted hover:bg-border",
          // Phones: three steps, then two
          i < 3 ? "col-span-2 md:col-span-1" : "col-span-3 md:col-span-1"
        )))}
      </div>
      {others.length > 0 && (
        <div className="grid grid-cols-2 gap-1 md:flex">{others.map((tab) => tabButton(tab, "rounded-md px-4"))}</div>
      )}
    </nav>
  );
}

export function PanelHeading({ title, count, children }: {
  title: React.ReactNode; count?: number; children?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <h2 className="text-xl font-semibold">
        {title}
        {count !== undefined && <span className="ml-2 font-medium tabular-nums text-muted-foreground">{count}</span>}
      </h2>
      {children && <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">{children}</div>}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder = "Search by customer name...", className }: {
  value: string; onChange: (value: string) => void; placeholder?: string; className?: string;
}) {
  return (
    <div className={cn("relative w-full sm:w-60", className)}>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input
        type="search"
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={cn(fieldClass, "pl-9")}
      />
    </div>
  );
}

/**
 * A label with its control. Use `group` when the control is a dropdown: a <label> around a
 * dropdown would open it again when an option is clicked.
 */
export function Field({ label, hint, error, group = false, className, children }: {
  label: string; hint?: React.ReactNode; error?: React.ReactNode; group?: boolean;
  className?: string; children: React.ReactNode;
}) {
  const text = <span className="mb-1.5 block text-sm font-medium text-muted-foreground">{label}</span>;
  return (
    <div className={cn("min-w-0", className)}>
      {group ? <div role="group" aria-label={label}>{text}{children}</div> : <label className="block">{text}{children}</label>}
      {error && <p role="alert" className="mt-1 text-sm font-medium text-destructive">{error}</p>}
      {hint && <p className="mt-1 text-sm text-muted-foreground">{hint}</p>}
    </div>
  );
}

/** One fact the app already knows: a label and its value, not a box to type in. */
export function Fact({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="break-words text-[17px] font-medium tabular-nums">{children || "—"}</dd>
    </div>
  );
}

export function Notice({ tone = "plain", children, className }: {
  tone?: "plain" | "gold" | "sapphire" | "error"; children: React.ReactNode; className?: string;
}) {
  return (
    <div className={cn("rounded-md px-4 py-3 text-[15px]", {
      plain: "bg-muted text-foreground",
      gold: "bg-gold-soft text-gold",
      sapphire: "bg-sapphire-soft text-sapphire",
      error: "border border-destructive text-destructive",
    }[tone], className)}>
      {children}
    </div>
  );
}

/** Shows the loading bars or the empty message until there are rows to show. */
export function ListState({ loading, empty, title, hint, children }: {
  loading: boolean; empty: boolean; title: string; hint?: string; children: React.ReactNode;
}) {
  if (loading) {
    return (
      <div className="space-y-2">
        {Array.from({ length: 5 }).map((_, i) => <Skeleton key={i} className="h-12 w-full" />)}
      </div>
    );
  }
  if (empty) {
    return (
      <div className="flex flex-col items-center rounded-md bg-muted px-4 py-12 text-center">
        <Package aria-hidden className="mb-3 h-8 w-8 text-muted-foreground" strokeWidth={1.5} />
        <p className="text-[17px] font-medium">{title}</p>
        {hint && <p className="text-[15px] text-muted-foreground">{hint}</p>}
      </div>
    );
  }
  return <>{children}</>;
}

/**
 * A table. When its own space is narrower than `cardsBelow` pixels, each row becomes a small
 * card instead (see .rows-table), so nothing scrolls sideways. A long list scrolls inside its
 * own box, with the headings staying in view, so the page stays short.
 */
export function RowsTable({ children, cardsBelow = 480, compact = false, className }: {
  children: React.ReactNode; cardsBelow?: number; compact?: boolean; className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setCards(el.offsetWidth < cardsBelow);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [cardsBelow]);
  return (
    <div ref={box} className={cn("rows-scroll relative overflow-auto rounded-md border", className)}>
      <table data-cards={cards} className={cn("rows-table w-full text-[15px]", compact && "compact")}>{children}</table>
    </div>
  );
}

/** A table cell. `label` is its heading on phones; `sub` is a quieter second line. */
export function Cell({ label, sub, num = false, className, children, ...rest }: {
  label?: string; sub?: React.ReactNode; num?: boolean;
} & React.TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td data-label={label} className={cn(num && "num", className)} {...rest}>
      {children}
      {sub != null && <span className="block text-sm font-normal text-muted-foreground">{sub}</span>}
    </td>
  );
}

export function StatusBadge({ status }: { status: string }) {
  return (
    <Badge variant={status === "rework" ? "destructive" : "secondary"} className="whitespace-nowrap capitalize">
      {status}
    </Badge>
  );
}

/** Says what the two due colours mean, under any table that shows them. */
export function DueKey() {
  return (
    <p className="mt-3 text-sm text-muted-foreground">
      Balance: <span className="font-semibold text-gold">gold</span> means the customer owes the shop,{" "}
      <span className="font-semibold text-sapphire">blue</span> with a minus means the shop owes the customer.
    </p>
  );
}
