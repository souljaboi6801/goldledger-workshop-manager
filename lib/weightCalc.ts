export type TouchType = "half" | "full" | "purity";

const HALF_PURITY = 99.5;
const FULL_PURITY = 99.9;

/**
 * Floor to 2 decimal places — the 3rd decimal is always 0, never rounded up.
 * The `1e-9` nudge guards against float imprecision (e.g. 2.8899999999997)
 * pushing a value just under a whole cent down to the wrong floor.
 */
function floorTo2(raw: number): number {
  return Math.floor(raw * 100 + 1e-9) / 100;
}

/**
 * Weight from the Touch/Fineness formula:
 *   Half:   (touchValue * 99.5) / fineness
 *   Full:   (touchValue * 99.9) / fineness
 *   Purity: (touchValue * customPurity) / fineness
 * Floored to 2 decimals — the 3rd decimal is always 0 (e.g. 2.8876 -> 2.88, not 2.89).
 */
export function calcWeight(
  touchValue: number,
  fineness: number,
  touchType: TouchType,
  customPurity?: number
): number {
  if (!touchValue || !fineness) return 0;
  const multiplier =
    touchType === "full" ? FULL_PURITY :
    touchType === "purity" ? (customPurity || 0) :
    HALF_PURITY;
  if (!multiplier) return 0;
  return floorTo2((touchValue * multiplier) / fineness);
}

/** Display a stored/measured weight with the 3rd decimal forced to 0 (floor, not round). */
export function formatMeasuredWeight(value: number | string | null | undefined): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (n === null || n === undefined || isNaN(n)) return "0.000";
  return floorTo2(n).toFixed(3);
}
