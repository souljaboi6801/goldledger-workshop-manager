"""Application settings, read from backend/.env (gitignored) or the environment."""

from functools import lru_cache
from pathlib import Path

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import URL, make_url

BACKEND_DIR = Path(__file__).resolve().parent.parent

# Query options that Prisma understands but libpq/psycopg rejects.
PRISMA_ONLY_PARAMS = ("pgbouncer", "connection_limit", "pool_timeout", "schema")


def to_psycopg_url(raw: str) -> URL:
    """Turn a Supabase/Prisma style URL into a SQLAlchemy + psycopg 3 URL."""
    url = make_url(raw)
    return url.set(drivername="postgresql+psycopg").difference_update_query(PRISMA_ONLY_PARAMS)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=BACKEND_DIR / ".env", extra="ignore")

    # SecretStr keeps the passwords out of logs, reprs and tracebacks.
    database_url: SecretStr  # transaction pooler (6543): the running API
    direct_url: SecretStr  # session pooler (5432): Alembic only
    shop_name: str = "Demo Jewellery Works"

    @property
    def app_db_url(self) -> URL:
        return to_psycopg_url(self.database_url.get_secret_value())

    @property
    def migration_db_url(self) -> URL:
        return to_psycopg_url(self.direct_url.get_secret_value())


@lru_cache
def get_settings() -> Settings:
    return Settings()
