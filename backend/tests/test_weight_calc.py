import json
from decimal import Decimal
from pathlib import Path

import pytest

from app.services.weight_calc import calc_weight, floor_to_2, format_measured_weight

# Answers produced by running the original frontend/lib/weightCalc.ts.
TS_CASES = json.loads((Path(__file__).parent / "fixtures" / "weight_cases.json").read_text())


@pytest.mark.parametrize(
    ("touch", "fineness", "touch_type", "purity", "expected"),
    [
        (10, 92, "half", None, "10.81"),  # 10.8152...
        (10, 92, "full", None, "10.85"),  # 10.8586...
        (10, 92, "purity", 91.6, "9.95"),  # 9.9565...
        (10, 99.5, "half", None, "10.00"),
        (2.8876, 99.5, "half", None, "2.88"),  # floored, never 2.89
        (2.89, 99.5, "half", None, "2.89"),  # an exact cent is kept
        (10, 92, "purity", 0, "0.00"),
        (10, 92, "purity", None, "0.00"),
        (10, 92, "half", 50, "10.81"),  # custom purity ignored unless purity
        (10, 92, None, None, "10.81"),  # unknown type counts as half
        (10, 92, "other", None, "10.81"),
        (0, 92, "half", None, "0.00"),
        (None, 92, "half", None, "0.00"),
        (10, 0, "full", None, "0.00"),
        (10, None, "full", None, "0.00"),
        (float("nan"), 92, "half", None, "0.00"),
        (0.001, 92, "half", None, "0.00"),
        (Decimal("10"), Decimal("92"), "half", None, "10.81"),
    ],
)
def test_calc_weight(touch, fineness, touch_type, purity, expected):
    result = calc_weight(touch, fineness, touch_type, purity)
    assert isinstance(result, Decimal)
    assert str(result) == expected


@pytest.mark.parametrize(
    ("raw", "expected"),
    [("2.8876", "2.88"), ("2.889999", "2.88"), ("2.8899999999997", "2.89"), ("-2.881", "-2.89")],
)
def test_floor_to_2(raw, expected):
    assert str(floor_to_2(Decimal(raw))) == expected


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (2.8876, "2.880"),
        (2.8899999999997, "2.890"),
        (0.1 + 0.2, "0.300"),
        (12, "12.000"),
        ("12.349", "12.340"),
        ("12.5+12.5", "12.500"),  # same as parseFloat
        ("abc", "0.000"),
        ("", "0.000"),
        (None, "0.000"),
        (float("nan"), "0.000"),
        (-0.0, "0.000"),
        (-1.005, "-1.010"),
    ],
)
def test_format_measured_weight(value, expected):
    assert format_measured_weight(value) == expected


def test_calc_weight_matches_typescript():
    assert len(TS_CASES["calc"]) == 300
    for touch, fineness, touch_type, purity, expected in TS_CASES["calc"]:
        assert float(calc_weight(touch, fineness, touch_type, purity)) == expected


def test_format_matches_typescript():
    assert len(TS_CASES["format"]) == 300
    for value, expected in TS_CASES["format"]:
        assert format_measured_weight(value) == expected
