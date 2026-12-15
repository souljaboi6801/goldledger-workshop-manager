"""Database engine and per-request session."""

from collections.abc import Iterator
from functools import lru_cache

from sqlalchemy import Engine, create_engine
from sqlalchemy.orm import Session

from app.config import get_settings


@lru_cache
def get_engine() -> Engine:
    return create_engine(
        get_settings().app_db_url,
        pool_pre_ping=True,
        connect_args={
            # The transaction pooler can hand each transaction a different server
            # connection, so server-side prepared statements must stay off.
            "prepare_threshold": None,
            "connect_timeout": 10,
        },
    )


def get_db() -> Iterator[Session]:
    with Session(get_engine()) as session:
        yield session
