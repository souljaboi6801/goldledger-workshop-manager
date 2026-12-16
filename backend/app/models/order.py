from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import FALSE, ZERO, Base, CreatedAt, CuidPk, UpdatedAt

if TYPE_CHECKING:
    from app.models.customer import Customer
    from app.models.masters import Employee, Model


class Order(Base):
    """One item of a bill. Items of a multi-item bill share bill_no and token_no."""

    __tablename__ = "orders"

    id: Mapped[CuidPk]
    token_no: Mapped[int]
    bill_no: Mapped[str]
    rec_date: Mapped[CreatedAt]
    contact_no: Mapped[str]
    customer_id: Mapped[str] = mapped_column(
        ForeignKey(
            "customers.id",
            name="orders_customer_id_fkey",
            ondelete="RESTRICT",
            onupdate="CASCADE",
        )
    )
    model_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "models.id", name="orders_model_id_fkey", ondelete="SET NULL", onupdate="CASCADE"
        )
    )
    employee_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "employees.id",
            name="orders_employee_id_fkey",
            ondelete="SET NULL",
            onupdate="CASCADE",
        )
    )
    weight: Mapped[float] = mapped_column(server_default=ZERO)
    fineness: Mapped[float] = mapped_column(server_default=ZERO)
    full_touch: Mapped[float] = mapped_column(server_default=ZERO)
    half_touch: Mapped[float] = mapped_column(server_default=ZERO)
    touch_mode: Mapped[str | None] = mapped_column(server_default=text("'half'"))
    touch_value: Mapped[float | None] = mapped_column(server_default=ZERO)
    touch_type: Mapped[str | None] = mapped_column(server_default=text("'half'"))
    custom_purity: Mapped[float | None]
    # Raw string such as "12.5+12.5". Never evaluated.
    length: Mapped[str | None]
    length_unit: Mapped[str] = mapped_column(server_default=text("'INCH'"))
    clip: Mapped[str | None]
    phone_order: Mapped[bool] = mapped_column(server_default=FALSE)
    seal: Mapped[str | None]
    final_weight: Mapped[float] = mapped_column(server_default=ZERO)
    balance: Mapped[float] = mapped_column(server_default=ZERO)
    wastage: Mapped[float] = mapped_column(server_default=ZERO)
    making_charges: Mapped[float] = mapped_column(server_default=ZERO)
    expected_delivery: Mapped[datetime | None]
    finished_weight: Mapped[float | None]
    total_weight: Mapped[float | None]
    given_weight: Mapped[float | None]
    order_balance: Mapped[float] = mapped_column(server_default=ZERO)
    original_balance: Mapped[float | None]
    status: Mapped[str] = mapped_column(server_default=text("'receiving'"))
    processing_confirmed: Mapped[bool] = mapped_column(server_default=FALSE)
    processing_confirmed_at: Mapped[datetime | None]
    gold_returned_immediately: Mapped[bool] = mapped_column(server_default=FALSE)
    is_rework: Mapped[bool] = mapped_column(server_default=FALSE)
    remarks: Mapped[str | None]
    weight_remarks: Mapped[str | None]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]
    # Empty for orders finished before these columns existed.
    completed_at: Mapped[datetime | None]
    delivered_at: Mapped[datetime | None]

    customer: Mapped[Customer] = relationship(back_populates="orders")
    model: Mapped[Model | None] = relationship(back_populates="orders")
    employee: Mapped[Employee | None] = relationship(back_populates="orders")
    due_payments: Mapped[list[DuePayment]] = relationship(
        back_populates="related_order",
        passive_deletes="all",
        order_by="DuePayment.paid_at, DuePayment.id",
    )


class DuePayment(Base):
    __tablename__ = "due_payments"

    id: Mapped[CuidPk]
    customer_id: Mapped[str] = mapped_column(
        ForeignKey(
            "customers.id",
            name="due_payments_customer_id_fkey",
            ondelete="RESTRICT",
            onupdate="CASCADE",
        )
    )
    related_order_id: Mapped[str | None] = mapped_column(
        ForeignKey(
            "orders.id",
            name="due_payments_related_order_id_fkey",
            ondelete="SET NULL",
            onupdate="CASCADE",
        )
    )
    previous_due: Mapped[float]
    amount_paid: Mapped[float]
    balance_due: Mapped[float]
    notes: Mapped[str | None]
    paid_at: Mapped[CreatedAt]

    customer: Mapped[Customer] = relationship(back_populates="due_payments")
    related_order: Mapped[Order | None] = relationship(back_populates="due_payments")
