from logging.config import fileConfig

from alembic import context
from sqlalchemy import NullPool, create_engine

from app.config import get_settings
from app.models import Base
from app.models.base import include_object

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name, disable_existing_loggers=False)

COMPARE_OPTS = {
    "compare_type": True,
    "compare_server_default": True,
    "include_object": include_object,
}


def run_migrations_offline() -> None:
    """Print the SQL instead of running it (alembic upgrade head --sql)."""
    context.configure(
        dialect_name="postgresql",
        target_metadata=Base.metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        **COMPARE_OPTS,
    )
    with context.begin_transaction():
        context.run_migrations()


def run_migrations_online() -> None:
    # Tests pass in a connection to their own local database.
    if (connection := config.attributes.get("connection")) is not None:
        context.configure(connection=connection, target_metadata=Base.metadata, **COMPARE_OPTS)
        with context.begin_transaction():
            context.run_migrations()
        return

    # Session pooler (5432): migrations need one steady connection.
    engine = create_engine(get_settings().migration_db_url, poolclass=NullPool)
    with engine.connect() as connection:
        context.configure(connection=connection, target_metadata=Base.metadata, **COMPARE_OPTS)
        with context.begin_transaction():
            context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
