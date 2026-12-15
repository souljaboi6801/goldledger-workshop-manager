import re

import pytest

from app import ids
from app.models.base import utcnow


def test_cuid_format():
    assert re.fullmatch(r"c[0-9a-z]{24}", ids.new_cuid())


def test_cuids_are_unique_and_sort_in_creation_order():
    """Within one process. A bill's items are created together, so item 1 is the primary row."""
    generated = [ids.new_cuid() for _ in range(20_000)]
    assert len(set(generated)) == len(generated)
    assert generated == sorted(generated)


@pytest.mark.parametrize("counter", [5, ids._BLOCK - 1])
def test_cuids_still_sort_if_the_clock_goes_back_or_the_counter_wraps(monkeypatch, counter):
    future_ms = 10**13  # later than now, so the clock looks like it went backwards
    monkeypatch.setattr(ids, "_last_ms", future_ms)
    monkeypatch.setattr(ids, "_counter", counter)
    before = "c" + ids._base36(future_ms, 8) + ids._base36(counter, 4)
    first, second = ids.new_cuid(), ids.new_cuid()
    assert before < first < second


def test_utcnow_has_no_timezone_and_millisecond_precision():
    now = utcnow()
    assert now.tzinfo is None
    assert now.microsecond % 1000 == 0
