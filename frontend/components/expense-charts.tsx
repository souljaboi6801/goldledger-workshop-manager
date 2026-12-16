"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatCurrency } from "@/lib/utils";

/** What was spent in each day, month or year. */
export function SpendingChart({ data }: { data: { label: string; amount: number }[] }) {
  const tick = { fill: "var(--muted-foreground)", fontSize: 13 };
  return (
    <figure>
      <div aria-hidden className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart accessibilityLayer={false} data={data} margin={{ top: 8, right: 0, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="label" tick={tick} axisLine={{ stroke: "var(--input)" }} tickLine={false} interval="preserveStartEnd" />
            <YAxis width={72} tick={tick} axisLine={false} tickLine={false} tickFormatter={(v) => `₹${Number(v).toLocaleString("en-IN")}`} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              formatter={(value) => [formatCurrency(Number(value)), "Spent"]}
              contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 14 }}
              labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
              itemStyle={{ color: "var(--foreground)" }}
            />
            <Bar dataKey="amount" name="Spent" fill="var(--primary)" maxBarSize={44} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* The same numbers for screen readers */}
      <div className="sr-only">
        <table>
          <thead><tr><th>Period</th><th>Spent</th></tr></thead>
          <tbody>{data.map((d, i) => <tr key={i}><td>{d.label}</td><td>{formatCurrency(d.amount)}</td></tr>)}</tbody>
        </table>
      </div>
    </figure>
  );
}

/** Each category's share of the spending, largest first. */
export function CategoryBars({ data }: { data: { name: string; value: number }[] }) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const top = data[0]?.value ?? 1;
  return (
    <ul className="max-h-[340px] space-y-3.5 overflow-y-auto pr-1">
      {data.map((d) => (
        <li key={d.name}>
          <div className="flex items-baseline justify-between gap-3 text-[15px]">
            <span className="min-w-0 break-words font-medium">{d.name}</span>
            <span className="shrink-0 tabular-nums">
              {formatCurrency(d.value)}{" "}
              <span className="inline-block w-10 text-right text-muted-foreground">{Math.round((d.value / total) * 100)}%</span>
            </span>
          </div>
          <div aria-hidden className="mt-1.5 h-2 rounded-[2px] bg-muted">
            <div className="h-full rounded-[2px] bg-primary" style={{ width: `${(d.value / top) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
