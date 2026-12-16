"use client";

import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export const KARATS = ["24K", "22K", "18K"] as const;
export type Karat = (typeof KARATS)[number];
export type RatePoint = { date: string } & Partial<Record<Karat, number>>;

const rupees = (v: number) => `₹${v.toLocaleString("en-IN")}`;
/* One colour from strong to light, because the karats are steps of one scale. */
const STRENGTH: Record<Karat, number> = { "24K": 1, "22K": 0.8, "18K": 0.6 };

/** The shop's rate per gram, one line for each karat, named at its last point. */
export function RateChart({ data }: { data: RatePoint[] }) {
  const tick = { fill: "var(--muted-foreground)", fontSize: 13 };
  return (
    <figure>
      <div aria-hidden className="h-[300px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart accessibilityLayer={false} data={data} margin={{ top: 10, right: 44, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="date" tick={tick} axisLine={{ stroke: "var(--input)" }} tickLine={false} minTickGap={24} />
            <YAxis width={72} tick={tick} axisLine={false} tickLine={false} domain={["auto", "auto"]} tickFormatter={rupees} />
            <Tooltip
              cursor={{ stroke: "var(--input)" }}
              formatter={(value, name) => [`${rupees(Number(value))} / g`, name]}
              contentStyle={{ background: "var(--popover)", border: "1px solid var(--border)", borderRadius: 6, fontSize: 14 }}
              labelStyle={{ color: "var(--foreground)", fontWeight: 600 }}
              itemStyle={{ color: "var(--foreground)" }}
            />
            {KARATS.map((k) => {
              const last = data.findLastIndex((d) => d[k] != null);
              return (
                <Line
                  key={k} dataKey={k} name={k} type="linear" stroke="var(--primary)" strokeOpacity={STRENGTH[k]} strokeWidth={2}
                  dot={{ r: 3, fill: "var(--primary)", fillOpacity: STRENGTH[k], strokeWidth: 0 }} activeDot={{ r: 5 }} isAnimationActive={false}
                  label={({ x, y, index }) => index === last
                    ? <text x={Number(x) + 9} y={Number(y) + 4} fill="var(--foreground)" fontSize={14} fontWeight={600}>{k}</text>
                    : <g />}
                />
              );
            })}
          </LineChart>
        </ResponsiveContainer>
      </div>
      {/* The same numbers for screen readers */}
      <div className="sr-only">
        <table>
          <thead><tr><th>Date</th>{KARATS.map((k) => <th key={k}>{k}</th>)}</tr></thead>
          <tbody>
            {data.map((d) => <tr key={d.date}><td>{d.date}</td>{KARATS.map((k) => <td key={k}>{d[k] != null ? rupees(d[k]) : "—"}</td>)}</tr>)}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
