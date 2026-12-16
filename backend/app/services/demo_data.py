"""The demo shop: invented customers, orders, dues, rates and expenses.

Ported from v1's seed-demo.ts. The same random numbers in the same order give the same shop
every time; only the dates move, so that some bills always came in, were finished and were picked
up yesterday.
"""

from collections.abc import Callable
from datetime import UTC, datetime, timedelta, timezone
from decimal import Decimal
from itertools import pairwise
from typing import Any

from sqlalchemy import delete, func, insert, select, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from app.ids import _base36
from app.models import (
    ActivityLog,
    Customer,
    DuePayment,
    Employee,
    Expense,
    ExpenseType,
    GoldRate,
    GoldRateHistory,
    Model,
    Order,
)
from app.models.base import Base, utcnow
from app.services.weight_calc import calc_weight, floor_to_2, to_decimal

DEMO_PROJECT = "bhrlabsvmsfwfryougpd"  # gold-due-dev. Not a secret: part of its public URL.
SEED = 20261215
IST = timezone(timedelta(hours=5, minutes=30))
BILL_COUNT = 80
HIGH_LOSS_BILL = 50  # finished yesterday with twice the usual wastage, for the loss report
RESET_LOCK = 20261216  # any fixed number: two resets never run at the same time

# Children first, so that the foreign keys allow it. The login tables are not in the list.
DEMO_TABLES: tuple[type[Base], ...] = (
    DuePayment,
    ActivityLog,
    Order,
    Customer,
    Model,
    Employee,
    GoldRate,
    GoldRateHistory,
    Expense,
    ExpenseType,
)

CITIES = [
    "Chennai", "Coimbatore", "Madurai", "Tiruchirappalli", "Salem", "Tirunelveli", "Erode",
    "Vellore", "Thanjavur", "Thoothukudi", "Dindigul", "Karur", "Kanchipuram", "Nagercoil",
    "Kumbakonam",
]  # fmt: skip
STREETS = [
    "Gandhi Street", "Nehru Road", "Kamarajar Salai", "Bazaar Street", "Temple Road",
    "Anna Nagar 2nd Street", "Periyar Road", "Market Road",
]  # fmt: skip
CUSTOMERS = [
    "Test Customer", "Murugan K", "Lakshmi R", "Senthil Kumar", "Kavitha S", "Ramesh Babu",
    "Meena A", "Arun Prakash", "Revathi M", "Karthik V", "Priya Dharshini", "Saravanan P",
    "Anitha J", "Vignesh R", "Deepa N", "Balaji S", "Sangeetha K", "Prakash M", "Malathi G",
    "Dinesh Kumar", "Bhuvaneswari T", "Selvam A", "Gowri S", "Manikandan R", "Nithya P",
    "Ganesh B", "Divya L", "Rajesh Kannan", "Jayanthi V", "Ashok Kumar",
]  # fmt: skip
MODELS = [
    ("CH01", "Rope Chain", "22K", 10, "8-24g", "chain"),
    ("CH02", "Box Chain", "22K", 11, "6-20g", "chain"),
    ("RG01", "Lakshmi Ring", "22K", 12, "3-8g", "ring"),
    ("RG02", "Plain Band Ring", "22K", 9, "2-6g", "ring"),
    ("AK01", "Kolusu Anklet", "22K", 13, "10-30g", "anklet"),
    ("AK02", "Bell Anklet", "22K", 14, "12-35g", "anklet"),
    ("BG01", "Kada Bangle", "22K", 11, "12-30g", "bangle"),
    ("BG02", "Plain Bangle", "18K", 8, "8-20g", "bangle"),
]
EMPLOYEES = [
    ("Velu M", "Goldsmith"), ("Muthu Kumar", "Goldsmith"), ("Kannan S", "Goldsmith"),
    ("Shanthi R", "Manager"), ("Raja P", "Sales"),
]  # fmt: skip
EXPENSE_TYPES = [
    "Rent", "Electricity", "Labour", "Tea & Snacks", "Polish & Chemicals", "Gas Cylinder",
    "Transport",
]  # fmt: skip
RATE_BASE = {"24K": 13450, "22K": 12330, "18K": 10090}
TOUCH_TYPES = ["half"] * 6 + ["full"] * 2 + ["purity"] * 2

Rows = dict[type[Base], list[dict[str, Any]]]


class NotTheDemoDatabase(RuntimeError):
    pass


def is_demo_database(url: URL) -> bool:
    """True only for gold-due-dev, through the pooler or directly."""
    host, user = url.host or "", url.username or ""
    pooler = host.endswith(".pooler.supabase.com") and user.endswith(f".{DEMO_PROJECT}")
    return pooler or host == f"db.{DEMO_PROJECT}.supabase.co"


def replace_demo_data(db: Session) -> dict[str, int]:
    """Delete everything in the demo tables and fill them again, as one transaction.

    Visitors see the old shop until the new one is complete; on an error nothing changes.
    """
    if not is_demo_database(db.get_bind().engine.url):
        raise NotTheDemoDatabase("Refused: this is not the gold-due-dev database")
    rows = build_demo_data(utcnow())
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": RESET_LOCK})
    for table in DEMO_TABLES:
        db.execute(delete(table))
    for table in reversed(DEMO_TABLES):
        db.execute(insert(table), rows[table])
    db.commit()
    return count_rows(db)


def count_rows(db: Session) -> dict[str, int]:
    return {
        table.__tablename__: db.scalar(select(func.count()).select_from(table)) or 0
        for table in DEMO_TABLES
    }


def build_demo_data(now: datetime) -> Rows:
    """All rows of the demo shop. Does not touch the database."""
    return _Shop(now).build()


class _Random:
    """mulberry32, the generator of the old script, so the shop stays the same."""

    def __init__(self, seed: int) -> None:
        self.state = seed

    def next(self) -> float:
        self.state = (self.state + 0x6D2B79F5) & 0xFFFFFFFF
        s = self.state
        t = (s ^ (s >> 15)) * (1 | s) & 0xFFFFFFFF
        t = (t + ((t ^ (t >> 7)) * (61 | t) & 0xFFFFFFFF)) & 0xFFFFFFFF ^ t
        return (t ^ (t >> 14)) / 4294967296

    def between(self, low: float, high: float) -> float:
        return low + self.next() * (high - low)

    def int(self, low: int, high: int) -> int:
        return int(self.between(low, high + 1))

    def pick(self, options):
        return options[int(self.next() * len(options))]

    def chance(self, probability: float) -> bool:
        return self.next() < probability


def _status(index: int) -> str:
    """The oldest bills are delivered, the newest are still at receiving."""
    for limit, status in (
        (34, "delivered"),
        (50, "completed"),
        (62, "processing"),
        (74, "pending"),
    ):
        if index < limit:
            return status
    return "receiving"


def _age(index: int) -> int:
    """How many days ago a bill came in. Bills in work are recent, delivered ones are older."""
    points = [(0, 75), (34, 20), (50, 9), (62, 5), (74, 2), (BILL_COUNT - 1, 1)]
    for (start, old), (end, new) in pairwise(points):
        if index <= end:
            return old - (index - start) * (old - new) // (end - start)
    return 1


class _Shop:
    # The order of the random calls matters: changing it changes the whole shop.

    def __init__(self, now: datetime) -> None:
        self.now = now
        self.r = _Random(SEED)
        self.ids = 0
        self.rows: Rows = {table: [] for table in DEMO_TABLES}

    def build(self) -> Rows:
        self.opened = self.days_ago(90, 10)
        self.masters()
        self.rates()
        self.due = [Decimal(0)] * len(CUSTOMERS)
        bills = [self.plan_bill(i) for i in range(BILL_COUNT)]
        for i in (64, 68, 71):  # were with a goldsmith and came back
            bills[i]["rework"] = True
        self.play(bills)
        for customer, due in zip(self.rows[Customer], self.due, strict=True):
            customer["total_due"] = float(due)
        for bill in bills:
            self.save_bill(bill)
        self.expenses()
        return self.rows

    # ── helpers

    def days_ago(self, days: int, hour: int = 11) -> datetime:
        """A time in the shop's working hours (India), stored as UTC and never in the future."""
        day = (self.now - timedelta(days=days)).replace(tzinfo=UTC).astimezone(IST)
        minute, second = self.r.int(0, 59), self.r.int(0, 59)
        local = day.replace(hour=hour, minute=minute, second=second, microsecond=0)
        return min(local.astimezone(UTC).replace(tzinfo=None), self.now)

    def later(self, date: datetime, days: int) -> datetime:
        """Some days later at the same time of day, but yesterday at the latest."""
        return date + timedelta(days=max(0, min(days, self.days_until_yesterday(date))))

    def days_until_yesterday(self, date: datetime) -> int:
        today = self.now.replace(tzinfo=UTC).astimezone(IST).date()
        return (today - date.replace(tzinfo=UTC).astimezone(IST).date()).days - 1

    def after(self, done: datetime, days: int) -> datetime:
        """Like later(), but spread over the days there are, not all on yesterday."""
        free = self.days_until_yesterday(done)
        return self.later(done, 1 + (days - 1) % free if free > 0 else 0)

    def new_id(self, date: datetime) -> str:
        """A cuid that sorts by `date`, so the first item of a bill has the lowest id."""
        ms = int(date.replace(tzinfo=UTC).timestamp() * 1000)
        counter, self.ids = self.ids, self.ids + 1
        tail = "".join(_base36(self.r.int(0, 35), 1) for _ in range(8))
        return f"c{_base36(ms, 8)}{_base36(counter, 4)}demo{tail}"

    # ── masters

    def masters(self) -> None:
        r, opened = self.r, self.opened
        for i, name in enumerate(CUSTOMERS):
            city = r.pick(CITIES) if i else "Chennai"
            at = opened + timedelta(minutes=i)
            self.rows[Customer].append(
                {
                    "id": self.new_id(at),
                    "customer_code": str(i + 1),
                    "name": name,
                    # Invented numbers only: everybody can open the demo.
                    "phone": f"9000000{i + 1:03}",
                    "city": city,
                    "id_proof_type": r.pick(["Aadhaar", "PAN", "Voter ID"])
                    if r.chance(0.6)
                    else None,
                    "id_proof_number": None,
                    "address": f"{r.int(1, 140)}, {r.pick(STREETS)}, {city}",
                    "created_at": at,
                    "updated_at": at,
                }
            )
        for customer in self.rows[Customer]:
            if customer["id_proof_type"]:
                customer["id_proof_number"] = f"DEMO-{r.int(1000, 9999)}-{r.int(1000, 9999)}"
        self.rows[Model] = [
            {
                "id": self.new_id(opened + timedelta(seconds=i)),
                "code": code,
                "name": name,
                "karat": karat,
                "making_charge_percent": charge,
                "weight_range": weights,
                "created_at": opened,
                "updated_at": opened,
            }
            for i, (code, name, karat, charge, weights, _) in enumerate(MODELS)
        ]
        self.rows[Employee] = [
            {
                "id": self.new_id(opened + timedelta(seconds=i)),
                "name": name,
                "role": role,
                "phone": f"90000009{i + 1:02}",
                "joined_at": self.days_ago(400 + i * 60),
                "created_at": opened,
                "updated_at": opened,
            }
            for i, (name, role) in enumerate(EMPLOYEES)
        ]

    def rates(self) -> None:
        """60 days of history and the current rate of each karat."""
        r = self.r
        current = {}
        for karat, base in RATE_BASE.items():
            rate = base * 0.95
            for days in range(60, -1, -1):
                rate *= 1 + r.between(-0.006, 0.0075)
                source = r.pick(["auto-live", "auto-live", "manual"]) if days else "auto-live"
                self.rows[GoldRateHistory].append(
                    {
                        "karat": karat,
                        "rate": int(rate + 0.5),
                        "source": source,
                        "recorded_at": self.days_ago(days, 10),
                    }
                )
            current[karat] = int(rate + 0.5)
        saved = self.now - timedelta(hours=1)
        self.rows[GoldRate] = [
            {
                "id": self.new_id(saved + timedelta(milliseconds=i)),
                "karat": karat,
                "rate_per_gram": rate,
                "created_at": self.days_ago(90),
                "updated_at": saved,
            }
            for i, (karat, rate) in enumerate(current.items())
        ]

    def expenses(self) -> None:
        r = self.r
        self.rows[ExpenseType] = [
            {
                "id": self.new_id(self.opened + timedelta(milliseconds=i)),
                "name": name,
                "created_at": self.opened,
            }
            for i, name in enumerate(EXPENSE_TYPES)
        ]
        amounts: dict[str, Callable[[], int]] = {
            "Rent": lambda: 18000,
            "Electricity": lambda: r.int(18, 42) * 100,
            "Labour": lambda: r.int(8, 30) * 100,
            "Gas Cylinder": lambda: 1150,
            "Transport": lambda: r.int(2, 12) * 50,
        }
        for i in range(32):
            date = self.days_ago(60 - i * 60 // 32, r.int(9, 18))
            category = r.pick(EXPENSE_TYPES[1:]) if i % 10 else "Rent"
            amount = amounts.get(category, lambda: r.int(3, 25) * 20)()
            self.rows[Expense].append(
                {
                    "id": self.new_id(date),
                    "category": category,
                    "amount": amount,
                    "note": r.pick(["Paid in cash", "UPI", "Monthly", "Shop use"])
                    if r.chance(0.4)
                    else None,
                    "date": date,
                    "created_by": "admin",
                    "created_at": date,
                    "updated_at": date,
                }
            )

    # ── orders

    def length(self, kind: str) -> tuple[str, str]:
        if kind == "chain":
            return self.r.pick(["16", "18", "20", "22", "24"]), "INCH"
        if kind == "ring":
            return str(self.r.int(10, 22)), "SIZE"
        if kind == "anklet":
            half = self.r.pick(["9.5", "10", "10.5", "11"])
            return f"{half}+{half}", "INCH"
        return self.r.pick(["2.4", "2.6", "2.8"]), "INCH"

    def plan_bill(self, i: int) -> dict[str, Any]:
        r, status = self.r, _status(i)
        received = self.days_ago(_age(i), r.int(10, 19))
        # Customer 1 has a settled bill, an open due and an order in work.
        customer = 0 if i in (5, 30, 55) else r.int(1, len(CUSTOMERS) - 1)
        phone_order = status in ("pending", "receiving") and r.chance(0.12)
        count = 1 if phone_order or not r.chance(0.3) else r.int(2, 3)

        # One gold measurement for the whole bill.
        touch_type, fineness, purity, touch = "half", 0, None, 0
        if not phone_order:
            touch_type = r.pick(TOUCH_TYPES)
            fineness = r.pick([91.6, 91.7, 91.75, 92, 92.5, 93])
            purity = r.pick([91.6, 92, 99]) if touch_type == "purity" else None
            touch = int(r.between(6, 22) * count * 1000 + 0.5) / 1000
        weight = calc_weight(touch, fineness, touch_type, purity)

        items = []
        for k in range(count):
            model = r.int(0, len(MODELS) - 1)
            kind = MODELS[model][5]
            length, unit = self.length(kind)
            items.append(
                {
                    "id": self.new_id(received + timedelta(seconds=k)),
                    "model": model,
                    "length": length,
                    "length_unit": unit,
                    "clip": r.pick(["S-Hook", "Lobster", "Spring Ring"]) if kind == "chain" else "",
                    "seal": r.pick(["916", "916 KDM", "", ""]),
                    "final_weight": _floor(
                        r.between(6, 20)
                        if phone_order
                        else float(weight) / count * r.between(0.9, 0.97)
                    ),
                    "making_charges": r.int(35, 180) * 10,
                    "remarks": r.pick(
                        [
                            "Matte finish",
                            "Urgent — wedding on Friday",
                            "Same design as sample",
                            "Light weight preferred",
                        ]
                    )
                    if r.chance(0.15)
                    else None,
                    "expected_delivery": received + timedelta(days=r.int(7, 15)),
                    "finished_weight": None,
                    "wastage": Decimal(0),
                }
            )
        x = r.next()
        target = "owes" if x < 0.5 else "shop owes" if x < 0.85 else "settled"
        return {
            "number": i + 1,
            "customer": customer,
            "received": received,
            "status": status,
            "phone_order": phone_order,
            "fineness": fineness,
            "touch": touch,
            "touch_type": touch_type,
            "purity": purity,
            "weight": weight,
            "weight_remarks": r.pick(
                ["Old jewel melted", "Includes 0.5g stone removed", "Coin + scrap"]
            )
            if not phone_order and r.chance(0.1)
            else None,
            "employee": None,
            "confirmed": False,
            "rework": False,
            "items": items,
            "completed": None,
            "delivered": None,
            "target": {5: "settled", 30: "owes"}.get(i, target),
            "balance": Decimal(0),
            "returned": False,
        }

    def play(self, bills: list[dict[str, Any]]) -> None:
        """Finish bills and take payments in date order, with the same rules as the app."""
        r = self.r
        events: list[tuple[datetime, Callable[[], None]]] = []
        for bill in bills:
            if bill["status"] == "receiving" or bill["phone_order"]:
                continue
            if bill["status"] != "pending" or bill["rework"]:
                bill["employee"] = r.int(0, 2)
            if bill["status"] == "processing":
                bill["confirmed"] = r.chance(0.5)
            finished = bill["status"] in ("completed", "delivered")
            if not finished and not bill["rework"]:
                continue

            self.weigh(bill)
            if bill["rework"]:
                continue  # back to pending: no due yet
            days = r.int(4, 9)
            if 48 <= bill["number"] <= 50:
                days = 99  # three bills were finished yesterday
            done = bill["completed"] = self.later(bill["received"], days)
            if bill["status"] == "delivered":
                # The last three were picked up yesterday.
                wait = 99 if bill["number"] > 31 else 1 + bill["number"] % 4
                bill["delivered"] = self.later(done, wait)
            events.append((done, lambda bill=bill: self.complete(bill)))

            paid_at = self.after(done, r.int(1, 20))
            target = bill["target"]
            # Bill 31 keeps customer 1's due open.
            if target == "settled" or (
                target == "owes" and bill["number"] != 31 and r.chance(0.45)
            ):
                full = target == "settled" or r.chance(0.4)
                events.append(
                    (paid_at, lambda b=bill, at=paid_at, f=full: self.customer_pays(b, at, f))
                )
            elif target == "shop owes" and r.chance(0.45):
                events.append((paid_at, lambda b=bill, at=paid_at: self.shop_returns(b, at)))
        for _, run in sorted(events, key=lambda event: event[0]):
            run()

    def weigh(self, bill: dict[str, Any]) -> None:
        """Finished weight and wastage: one combined measurement for each batch."""
        r, items = self.r, bill["items"]
        split = len(items) > 1 and r.chance(0.35)
        batches = [items[:1], items[1:]] if split else [items]
        if bill["rework"]:
            change = r.between(-1, 1)
        elif bill["target"] == "owes":
            change = r.between(0.25, 3.5)
        elif bill["target"] == "shop owes":
            change = -r.between(0.15, 2.5)
        else:
            change = r.between(0.3, 2.5)
        used = float(bill["weight"]) + change
        total = float(sum(item["final_weight"] for item in items))
        for batch in batches:
            part = used * float(sum(item["final_weight"] for item in batch)) / total
            share = r.between(0.04, 0.07)
            if bill["number"] == HIGH_LOSS_BILL:
                share *= 2
            wastage = _floor(part * share)
            for item in batch:
                item["finished_weight"], item["wastage"] = Decimal(0), Decimal(0)
            batch[0]["finished_weight"] = _floor(part - float(wastage))
            batch[0]["wastage"] = wastage

    def complete(self, bill: dict[str, Any]) -> None:
        used = sum(item["finished_weight"] + item["wastage"] for item in bill["items"])
        bill["balance"] = used - bill["weight"]
        bill["returned"] = (
            bill["target"] == "shop owes" and bill["balance"] < 0 and self.r.chance(0.3)
        )
        if not bill["returned"]:
            self.due[bill["customer"]] += bill["balance"]

    def customer_pays(self, bill: dict[str, Any], at: datetime, full: bool) -> None:
        if bill["balance"] <= 0:
            return
        amount = bill["balance"]
        if not full:
            amount = _floor(float(amount) * self.r.between(0.3, 0.7))
        self.pay(bill, at, amount, -amount, full)

    def shop_returns(self, bill: dict[str, Any], at: datetime) -> None:
        previous = self.due[bill["customer"]]
        if bill["returned"] or bill["balance"] >= 0 or previous >= 0:
            return
        amount = -bill["balance"]
        if not self.r.chance(0.6):
            amount = _floor(float(amount) * self.r.between(0.3, 0.7))
        # Never more than the shop owes this customer in total, like the app.
        amount = min(amount, -previous)
        self.pay(bill, at, amount, amount, None)
        customer = self.rows[Customer][bill["customer"]]
        self.rows[ActivityLog].append(
            {
                "id": self.new_id(at),
                "action": "gold_returned",
                "entity_type": "customer",
                "entity_id": customer["id"],
                "description": f"Shop returned {amount:.3f}g to {customer['name']}",
                "metadata_": {
                    "previousDue": float(previous),
                    "amountReturned": float(amount),
                    "balanceDue": float(previous + amount),
                    "relatedOrderId": bill["items"][0]["id"],
                },
                "created_at": at,
            }
        )

    def pay(
        self,
        bill: dict[str, Any],
        at: datetime,
        amount: Decimal,
        change: Decimal,
        full: bool | None,
    ) -> None:
        previous = self.due[bill["customer"]]
        self.due[bill["customer"]] = previous + change
        self.rows[DuePayment].append(
            {
                "id": self.new_id(at),
                "customer_id": self.rows[Customer][bill["customer"]]["id"],
                "related_order_id": bill["items"][0]["id"],
                "previous_due": float(previous),
                "amount_paid": float(amount),
                "balance_due": float(previous + change),
                "notes": "Gold returned to customer by shop"
                if full is None
                else "Full settlement"
                if full
                else self.r.pick(["Part payment", "Paid in old gold", None]),
                "paid_at": at,
            }
        )

    def save_bill(self, bill: dict[str, Any]) -> None:
        customer = self.rows[Customer][bill["customer"]]
        worker = bill["employee"]
        for index, item in enumerate(bill["items"]):
            first = index == 0  # only the first row of a bill holds its due
            finished = item["finished_weight"]
            self.rows[Order].append(
                {
                    "id": item["id"],
                    "token_no": bill["number"],
                    "bill_no": str(2400 + bill["number"]),
                    "rec_date": bill["received"],
                    "contact_no": customer["phone"],
                    "customer_id": customer["id"],
                    "model_id": self.rows[Model][item["model"]]["id"],
                    "employee_id": None if worker is None else self.rows[Employee][worker]["id"],
                    "weight": float(bill["weight"]),
                    "fineness": bill["fineness"],
                    "touch_mode": None if bill["touch_type"] == "purity" else bill["touch_type"],
                    "touch_value": bill["touch"],
                    "touch_type": bill["touch_type"],
                    "custom_purity": bill["purity"],
                    "length": item["length"],
                    "length_unit": item["length_unit"],
                    "clip": item["clip"],
                    "phone_order": bill["phone_order"],
                    "seal": item["seal"],
                    "final_weight": float(item["final_weight"]),
                    "wastage": float(item["wastage"]),
                    "making_charges": item["making_charges"],
                    "expected_delivery": item["expected_delivery"],
                    "finished_weight": None if finished is None else float(finished),
                    "total_weight": None if finished is None else float(finished + item["wastage"]),
                    "given_weight": float(bill["weight"])
                    if bill["status"] == "delivered"
                    else None,
                    "order_balance": float(bill["balance"]) if first else 0,
                    "original_balance": float(bill["balance"])
                    if first and bill["completed"]
                    else None,
                    "status": "pending" if bill["rework"] else bill["status"],
                    "processing_confirmed": bill["confirmed"],
                    "processing_confirmed_at": self.later(bill["received"], 1)
                    if bill["confirmed"]
                    else None,
                    "gold_returned_immediately": first and bill["returned"],
                    "is_rework": bill["rework"],
                    "remarks": item["remarks"],
                    "weight_remarks": bill["weight_remarks"],
                    "created_at": bill["received"],
                    "updated_at": bill["delivered"] or bill["completed"] or bill["received"],
                    "completed_at": bill["completed"],
                    "delivered_at": bill["delivered"],
                }
            )


def _floor(value: float) -> Decimal:
    return floor_to_2(to_decimal(value))
