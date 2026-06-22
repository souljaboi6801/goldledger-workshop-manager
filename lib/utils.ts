import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 0,
  }).format(amount);
}

/** Always render a weight with exactly 3 decimals (7.5 → "7.500", 7 → "7.000"). */
export function formatWeight(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (n === null || n === undefined || isNaN(n)) return "0.000";
  return n.toFixed(3);
}

export function formatDate(date: Date | string | null | undefined): string {
  try {
    if (!date) return "—";

    const d = new Date(date);

    // Guard against invalid dates ("Invalid time value")
    if (isNaN(d.getTime())) return "—";

    return new Intl.DateTimeFormat("en-IN", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    }).format(d);
  } catch {
    return "—";
  }
}

export function calculateOrderTotal(
  weightGrams: number,
  ratePerGram: number,
  makingChargePercent: number
): number {
  const metalCost = weightGrams * ratePerGram;
  const makingCharge = metalCost * (makingChargePercent / 100);
  return metalCost + makingCharge;
}
