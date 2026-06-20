"use client";

/**
 * Off-screen container whose contents are revealed (and the rest of the page
 * hidden) by the `@media print` rules in globals.css that target `#print-area`.
 * It stays in the DOM with real content so `window.print()` always has something
 * to render — fixing the "blank print preview" issue (FIX 8).
 *
 * Only one #print-area should be mounted at a time; since order tabs are
 * conditionally rendered, only the active tab's print area exists.
 */
export function PrintArea({ children, active = true }: { children: React.ReactNode; active?: boolean }) {
  // When several views mount their own PrintArea, only the one actively printing
  // should exist in the DOM — otherwise the empty ones (absolute-positioned by the
  // @media print rules) overlay the real content. Pass active={isPrinting} in those
  // shared-view cases; single-use call sites can omit it (defaults to true).
  if (!active) return null;
  return (
    <div id="print-area" aria-hidden style={{ display: "none" }}>
      {children}
    </div>
  );
}

const th: React.CSSProperties = {
  textAlign: "left", padding: "6px 8px", fontSize: "12px",
  borderBottom: "2px solid #000", whiteSpace: "nowrap",
};
const td: React.CSSProperties = {
  padding: "6px 8px", fontSize: "12px", borderBottom: "1px solid #ccc",
};

/** A simple printable list table for the order tabs. */
export function PrintList({
  title, headers, rows,
}: {
  title: string;
  headers: string[];
  rows: (string | number)[][];
}) {
  return (
    <PrintArea>
      <h2 style={{ fontSize: "18px", margin: "0 0 2px", color: "#000" }}>{title}</h2>
      <p style={{ fontSize: "12px", margin: "0 0 14px", color: "#000" }}>
        {new Date().toLocaleString("en-IN")} · {rows.length} order{rows.length === 1 ? "" : "s"}
      </p>
      <table style={{ width: "100%", borderCollapse: "collapse", color: "#000" }}>
        <thead>
          <tr>{headers.map((h) => <th key={h} style={th}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>{r.map((c, j) => <td key={j} style={td}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </PrintArea>
  );
}
