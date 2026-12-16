import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import select, text

from app.models import Base, GoldRate, LoginOtp, Order


@pytest.mark.db
def test_models_match_the_database_exactly(db_conn):
    """What `alembic revision --autogenerate` would generate: nothing."""
    context = MigrationContext.configure(
        db_conn, opts={"compare_type": True, "compare_server_default": True}
    )
    assert compare_metadata(context, Base.metadata) == []


def test_migrations_build_exactly_the_models(local_engine):
    with local_engine.connect() as conn:
        context = MigrationContext.configure(
            conn, opts={"compare_type": True, "compare_server_default": True}
        )
        assert compare_metadata(context, Base.metadata) == []


@pytest.mark.db
@pytest.mark.parametrize("mapper", list(Base.registry.mappers), ids=lambda m: m.class_.__name__)
def test_every_model_can_be_queried(db_conn, mapper):
    db_conn.execute(select(mapper.class_).limit(1)).all()


@pytest.mark.db
def test_row_level_security_is_on_for_every_app_table(db_conn):
    enabled = db_conn.scalars(
        text(
            "SELECT relname FROM pg_class WHERE relrowsecurity "
            "AND relnamespace = 'public'::regnamespace"
        )
    ).all()
    assert set(Base.metadata.tables) <= set(enabled)


def test_login_otp_keeps_camel_case_names():
    assert LoginOtp.__tablename__ == "LoginOtp"
    assert {"expiresAt", "createdAt"} <= set(LoginOtp.__table__.columns.keys())


def test_updated_at_is_set_by_python_on_insert_and_update():
    for model in (Order, GoldRate):
        column = model.__table__.c.updated_at
        assert column.default is not None
        assert column.onupdate is not None
