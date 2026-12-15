from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Index
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import ZERO, Base, CreatedAt, CuidPk, UpdatedAt

if TYPE_CHECKING:
    from app.models.order import DuePayment, Order


class Customer(Base):
    __tablename__ = "customers"
    __table_args__ = (
        Index("customers_customer_code_key", "customer_code", unique=True),
        Index("customers_phone_key", "phone", unique=True),
    )

    id: Mapped[CuidPk]
    # Display number only. Never use it in relations or joins.
    customer_code: Mapped[str | None]
    name: Mapped[str]
    phone: Mapped[str | None]
    city: Mapped[str | None]
    id_proof_type: Mapped[str | None]
    id_proof_number: Mapped[str | None]
    address: Mapped[str | None]
    total_due: Mapped[float] = mapped_column(server_default=ZERO)
    last_whatsapp_alert_at: Mapped[datetime | None]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]

    orders: Mapped[list[Order]] = relationship(back_populates="customer", passive_deletes="all")
    due_payments: Mapped[list[DuePayment]] = relationship(
        back_populates="customer", passive_deletes="all"
    )
