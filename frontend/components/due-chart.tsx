"use client";

import { Bar, BarChart, LabelList, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export interface DueMonth { month: string; customersOwe: number; shopOwes: number }

const OWE = "Customers owe shop";
const SHOP = "Shop owes customers";

/** Chart labels: no text at all for an empty month. */
const label = (v: unknown) => (Number(v) ? Math.abs(Number(v)).toFixed(3) : "");

/** What customers owe goes up from the line, what the shop owes goes down. */
export function DueChart({ data }: { data: DueMonth[] }) {
  const rows = data.map((d) => ({ month: d.month, owe: d.customersOwe, shop: -d.shopOwes }));
  const text = { fill: "var(--muted-foreground)", fontSize: 13 };

  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-[2px] bg-gold-fill" />{OWE}</span>
        <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-[2px] bg-sapphire-fill" />{SHOP}</span>
      </figcaption>
      <div aria-hidden className="h-[260px]">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart accessibilityLayer={false} data={rows} stackOffset="sign" margin={{ top: 22, right: 0, bottom: 0, left: 0 }}>
            <XAxis dataKey="month" tick={{ ...text, fontSize: 14 }} axisLine={false} tickLine={false} />
            <YAxis hide padding={{ bottom: 22 }} />
            <Tooltip
              cursor={{ fill: "var(--muted)" }}
              formatter={(value, name) => [`${Math.abs(Number(value)).toFixed(3)} g`, name]}
              contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 14 }}
              labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
              itemStyle={{ color: "var(--foreground)" }}
            />
            <ReferenceLine y={0} stroke="var(--input)" />
            <Bar dataKey="owe" name={OWE} stackId="due" fill="var(--gold-fill)" maxBarSize={44} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              <LabelList dataKey="owe" position="top" formatter={label} style={text} className="hidden lg:block" />
            </Bar>
            <Bar dataKey="shop" name={SHOP} stackId="due" fill="var(--sapphire-fill)" maxBarSize={44} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              <LabelList dataKey="shop" position="top" formatter={label} style={text} className="hidden lg:block" />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      {/* The same numbers for screen readers */}
      <div className="sr-only">
      <table>
        <thead><tr><th>Month</th><th>{OWE} (g)</th><th>{SHOP} (g)</th></tr></thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.month}><td>{d.month}</td><td>{d.customersOwe.toFixed(3)}</td><td>{d.shopOwes.toFixed(3)}</td></tr>
          ))}
        </tbody>
      </table>
      </div>
    </figure>
  );
}
