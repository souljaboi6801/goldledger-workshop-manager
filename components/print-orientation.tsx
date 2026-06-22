"use client";

import { useEffect } from "react";

/**
 * Sets the print page orientation per-report at print time. Only ONE #print-area has
 * content during any print (the active one), so we detect whether that content is a
 * wide table (`.print-wide-table`, e.g. Order History / status reports) and inject a
 * matching @page rule. Narrow prints (Expense, single bill, due timeline) stay portrait.
 *
 * This avoids Chrome's unreliable named-@page-with-size behaviour, which was rotating
 * the portrait Expense report onto a landscape sheet.
 */
export function PrintOrientation() {
  useEffect(() => {
    const STYLE_ID = "dynamic-print-page";

    const apply = () => {
      const wide = !!document.querySelector("#print-area .print-wide-table");
      let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
      if (!style) {
        style = document.createElement("style");
        style.id = STYLE_ID;
        document.head.appendChild(style);
      }
      style.textContent = `@page { size: ${wide ? "landscape" : "portrait"}; margin: 12mm; }`;
    };

    const clear = () => {
      document.getElementById(STYLE_ID)?.remove();
    };

    window.addEventListener("beforeprint", apply);
    window.addEventListener("afterprint", clear);
    return () => {
      window.removeEventListener("beforeprint", apply);
      window.removeEventListener("afterprint", clear);
    };
  }, []);

  return null;
}
