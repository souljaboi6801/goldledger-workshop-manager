"""Master data: jewellery models, employees, gold rates, expense types, expenses."""

from __future__ import annotations

from datetime import datetime
from typing import TYPE_CHECKING

from sqlalchemy import Index, text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import NOW, ZERO, Base, CreatedAt, CuidPk, UpdatedAt, utcnow

if TYPE_CHECKING:
    from app.models.order import Order


class Model(Base):
    """A jewellery design (chain, ring...), not an ORM concept."""

    __tablename__ = "models"
    __table_args__ = (Index("models_code_key", "code", unique=True),)

    id: Mapped[CuidPk]
    code: Mapped[str | None]
    name: Mapped[str]
    karat: Mapped[str | None]
    making_charge_percent: Mapped[float] = mapped_column(server_default=ZERO)
    weight_range: Mapped[str | None]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]

    orders: Mapped[list[Order]] = relationship(back_populates="model", passive_deletes="all")


class Employee(Base):
    __tablename__ = "employees"

    id: Mapped[CuidPk]
    name: Mapped[str]
    role: Mapped[str]
    phone: Mapped[str | None]
    joined_at: Mapped[CreatedAt]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]

    orders: Mapped[list[Order]] = relationship(back_populates="employee", passive_deletes="all")


class GoldRate(Base):
    __tablename__ = "gold_rates"

    id: Mapped[CuidPk]
    karat: Mapped[str]
    rate_per_gram: Mapped[float]
    # The only updated_at column that also has a database default.
    updated_at: Mapped[datetime] = mapped_column(
        default=utcnow, onupdate=utcnow, server_default=NOW
    )
    created_at: Mapped[CreatedAt]


class GoldRateHistory(Base):
    __tablename__ = "gold_rate_history"

    id: Mapped[int] = mapped_column(primary_key=True)
    karat: Mapped[str]
    rate: Mapped[float]
    source: Mapped[str] = mapped_column(server_default=text("'manual'"))
    recorded_at: Mapped[CreatedAt]


class Expense(Base):
    __tablename__ = "expenses"

    id: Mapped[CuidPk]
    category: Mapped[str]
    amount: Mapped[float]
    note: Mapped[str | None]
    date: Mapped[CreatedAt]
    created_by: Mapped[str | None]
    created_at: Mapped[CreatedAt]
    updated_at: Mapped[UpdatedAt]


class ExpenseType(Base):
    __tablename__ = "expense_types"
    __table_args__ = (Index("expense_types_name_key", "name", unique=True),)

    id: Mapped[CuidPk]
    name: Mapped[str]
    created_at: Mapped[CreatedAt]
