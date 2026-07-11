"use client";

import * as React from "react";

interface DecimalInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> {
  /** Numeric form value (0 is rendered as an empty field so placeholders show). */
  value: number;
  onChange: (value: number) => void;
  /** When set, reformat the field to this many decimals on blur (e.g. 3 → "7.500"). */
  decimals?: number;
}

/**
 * FIX 4 + FIX 5: a decimal-friendly text input.
 * - type="text" + inputMode="decimal" so values like 0.0001 / 0.030 / 29.970 are typeable
 * - keeps its own string state so trailing/leading zeros aren't clobbered while typing
 * - strips stray leading zeros (keeps "0.")
 * - shows empty (placeholder) when the underlying value is 0
 * - always reports a number to the form via onChange (parseFloat || 0)
 */
export const DecimalInput = React.forwardRef<HTMLInputElement, DecimalInputProps>(
  ({ value, onChange, decimals, onBlur, ...props }, ref) => {
    const format = (n: number) => (decimals != null ? n.toFixed(decimals) : String(n));
    const [str, setStr] = React.useState(value ? format(value) : "");

    // Sync when the value changes from outside (reset, auto-calc, phone-order zeroing,
    // initial load) without disturbing an in-progress entry like "0." or "1.2".
    React.useEffect(() => {
      if ((parseFloat(str) || 0) !== (value || 0)) {
        setStr(value ? format(value) : "");
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [value]);

    const handleChange = (raw: string) => {
      // allow only digits and a single dot
      let v = raw.replace(/[^0-9.]/g, "");
      const dot = v.indexOf(".");
      if (dot !== -1) {
        v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, "");
      }
      // strip leading zeros (but keep "0." and a lone "0")
      if (v.length > 1 && v.startsWith("0") && !v.startsWith("0.")) {
        v = v.replace(/^0+/, "");
        if (v === "" || v.startsWith(".")) v = "0" + v;
      }
      setStr(v);
      onChange(parseFloat(v) || 0);
    };

    const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
      if (decimals != null && str.trim() !== "") {
        const n = parseFloat(str);
        if (!isNaN(n)) setStr(n.toFixed(decimals));
      }
      onBlur?.(e);
    };

    return (
      <input
        ref={ref}
        type="text"
        inputMode="decimal"
        value={str}
        onChange={(e) => handleChange(e.target.value)}
        onBlur={handleBlur}
        {...props}
      />
    );
  }
);
DecimalInput.displayName = "DecimalInput";
