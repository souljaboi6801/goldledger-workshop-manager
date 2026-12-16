"""The demo shop must look real and agree with the app's own rules."""

from collections import Counter, defaultdict
from datetime import datetime

import pytest
from sqlalchemy import make_url, select
from sqlalchemy.orm import selectinload

from app.models import Customer, DuePayment, Order, TwoFactorSession
from app.models.base import utcnow
from app.services import demo_data
from app.services.demo_data import (
    DEMO_PROJECT,
    NotTheDemoDatabase,
    build_demo_data,
    count_rows,
    is_demo_database,
    replace_demo_data,
)
from app.services.due import live_due
from app.services.weight_calc import calc_weight

NOW = datetime(2026, 12, 16, 20, 30)  # 2 am in India, when the nightly job runs


@pytest.fixture
def allow_local(monkeypatch):
    monkeypatch.setattr(demo_data, "is_demo_database", lambda url: True)


@pytest.mark.parametrize(
    ("url", "allowed"),
    [
        (f"postgresql://postgres.{DEMO_PROJECT}:x@aws-1-ap-south-1.pooler.supabase.com:6543/p", 1),
        (f"postgresql://postgres:x@db.{DEMO_PROJECT}.supabase.co:5432/postgres", 1),
        ("postgresql://postgres.otherproject:x@aws-1-ap-south-1.pooler.supabase.com:6543/p", 0),
        ("postgresql://postgres:x@db.otherproject.supabase.co:5432/postgres", 0),
        (f"postgresql://postgres.{DEMO_PROJECT}:x@example.com:5432/postgres", 0),
        (f"postgresql://postgres:x@example.com/{DEMO_PROJECT}", 0),
        ("postgresql://postgres:x@localhost:5432/postgres", 0),
    ],
)
def test_only_gold_due_dev_is_accepted(url, allowed):
    assert is_demo_database(make_url(url)) is bool(allowed)


def test_refuses_another_database_and_keeps_its_rows(local_db):
    local_db.add(Customer(name="Keep me"))
    local_db.commit()
    with pytest.raises(NotTheDemoDatabase):
        replace_demo_data(local_db)
    assert local_db.scalars(select(Customer.name)).all() == ["Keep me"]


def test_same_shop_every_time():
    assert build_demo_data(NOW) == build_demo_data(NOW)


def test_nothing_is_dated_in_the_future():
    for table, rows in build_demo_data(NOW).items():
        for row in rows:
            late = [k for k, v in row.items() if isinstance(v, datetime) and v > NOW]
            assert set(late) <= {"expected_delivery"}, (table, row)


def test_reset_replaces_visitor_changes_but_not_logins(local_db, allow_local):
    local_db.add_all([Customer(name="Visitor"), TwoFactorSession(session_id="s", user_id="u")])
    local_db.commit()
    first = replace_demo_data(local_db)
    assert replace_demo_data(local_db) == first == count_rows(local_db)
    assert first["customers"] == 30
    assert local_db.scalar(select(Customer).where(Customer.name == "Visitor")) is None
    assert local_db.get(TwoFactorSession, "s")


def test_a_failed_reset_changes_nothing(local_db, allow_local, monkeypatch):
    local_db.add(Customer(name="Keep me"))
    local_db.commit()
    rows = build_demo_data(utcnow())
    rows[DuePayment][0]["customer_id"] = "nobody"
    monkeypatch.setattr(demo_data, "build_demo_data", lambda now: rows)
    with pytest.raises(Exception, match="due_payments_customer_id_fkey"):
        replace_demo_data(local_db)
    local_db.rollback()
    assert local_db.scalars(select(Customer.name)).all() == ["Keep me"]


def test_weights_and_dues_follow_the_app_rules(local_db, allow_local):
    replace_demo_data(local_db)
    orders = local_db.scalars(
        select(Order).options(selectinload(Order.due_payments)).order_by(Order.id)
    ).all()
    assert set(Counter(o.status for o in orders)) == {
        "receiving", "pending", "processing", "completed", "delivered",
    }  # fmt: skip
    bills = defaultdict(list)
    for order in orders:
        bills[order.bill_no].append(order)
        weight = calc_weight(
            order.touch_value, order.fineness, order.touch_type, order.custom_purity
        )
        assert order.weight == float(weight)
    assert len(bills) == 80
    for order in orders:
        assert bool(order.completed_at) == (order.status in ("completed", "delivered"))
        assert bool(order.delivered_at) == (order.status == "delivered")
        if order.completed_at:
            assert order.rec_date < order.completed_at
        if order.delivered_at:
            assert order.completed_at < order.delivered_at

    totals = defaultdict(float)
    for first, *others in bills.values():
        assert all(o.order_balance == 0 and not o.due_payments for o in others)
        totals[first.customer_id] += float(live_due(first))
    customers = local_db.scalars(select(Customer).order_by(Customer.created_at)).all()
    for customer in customers:
        assert customer.total_due == pytest.approx(totals[customer.id], abs=1e-9)
        assert customer.phone.startswith("9000000")
    assert customers[0].total_due > 0  # "Test Customer" always has a due to show
    assert any(c.total_due < 0 for c in customers)


def test_screens_open_on_the_demo_shop(admin, local_db, allow_local):
    replace_demo_data(local_db)
    for path in ("/orders", "/customers", "/reports/due?filter=pending", "/expenses", "/rates"):
        assert admin.get(path).status_code == 200, path
