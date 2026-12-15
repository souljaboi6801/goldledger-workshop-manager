"""Weight maths, ported from frontend/lib/weightCalc.ts using Decimal."""

import re
from decimal import ROUND_FLOOR, Decimal

Number = Decimal | float | int

HALF_PURITY = Decimal("99.5")
FULL_PURITY = Decimal("99.9")

_CENT = Decimal("0.01")
# Same nudge as the TypeScript version: a stored float such as 2.8899999999997 means 2.89.
_NUDGE = Decimal("1e-9")
_LEADING_NUMBER = re.compile(r"\s*[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?", re.IGNORECASE)


def _to_decimal(value: Number | None) -> Decimal:
    """Convert through str so 91.6 becomes exactly 91.6. None and NaN count as 0."""
    number = Decimal(str(value)) if value is not None else Decimal(0)
    return number if number.is_finite() else Decimal(0)


def floor_to_2(raw: Decimal) -> Decimal:
    """Floor to 2 decimals. The 3rd decimal is always 0, never rounded up."""
    floored = (raw * 100 + _NUDGE).to_integral_value(rounding=ROUND_FLOOR)
    return (floored * _CENT).quantize(_CENT)


def calc_weight(
    touch_value: Number | None,
    fineness: Number | None,
    touch_type: str | None,
    custom_purity: Number | None = None,
) -> Decimal:
    """Weight from touch and fineness, floored to 2 decimals (2.8876 -> 2.88).

    Half:   touch * 99.5 / fineness
    Full:   touch * 99.9 / fineness
    Purity: touch * custom_purity / fineness

    Any other touch type counts as half, as in the original.
    """
    touch, fine = _to_decimal(touch_value), _to_decimal(fineness)
    if touch_type == "full":
        multiplier = FULL_PURITY
    elif touch_type == "purity":
        multiplier = _to_decimal(custom_purity)
    else:
        multiplier = HALF_PURITY
    if not touch or not fine or not multiplier:
        return Decimal("0.00")
    return floor_to_2(touch * multiplier / fine)


def format_measured_weight(value: Number | str | None) -> str:
    """Show a weight with 3 decimals, the 3rd always 0 (floored, not rounded)."""
    if isinstance(value, str):
        # Like parseFloat: read the leading number, ignore the rest.
        match = _LEADING_NUMBER.match(value)
        value = Decimal(match.group().strip()) if match else None
    floored = floor_to_2(_to_decimal(value))
    return f"{floored or Decimal(0):.3f}"
