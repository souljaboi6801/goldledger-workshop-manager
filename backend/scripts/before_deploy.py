"""Vercel runs this before a new version goes online (see [tool.vercel.scripts]).

It brings the database up to date first. If that fails, the deploy stops and the old version
stays online.
"""

import os

from alembic import command
from alembic.config import Config

from app.config import BACKEND_DIR, get_settings
from app.services.demo_data import is_demo_database


def main() -> int:
    if os.environ.get("VERCEL_ENV") != "production":
        print("Not the production deploy: the database is left alone.")
        return 0
    if not is_demo_database(get_settings().migration_db_url):
        print("REFUSED: DIRECT_URL is not the gold-due-dev database.")
        return 1
    command.upgrade(Config(str(BACKEND_DIR / "alembic.ini")), "head")
    print("The database is up to date.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
