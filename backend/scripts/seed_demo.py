"""Fill gold-due-dev with the demo shop again.

    uv run python -m scripts.seed_demo          shows what is in the database now
    uv run python -m scripts.seed_demo --reset  DELETES the demo tables and fills them again

It refuses any other database. The login tables are never touched.
"""

import sys

from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.config import get_settings
from app.services.demo_data import count_rows, is_demo_database, replace_demo_data


def main() -> int:
    url = get_settings().migration_db_url
    if not is_demo_database(url):
        print("REFUSED: DIRECT_URL is not the gold-due-dev database.")
        return 1
    with Session(create_engine(url)) as db:
        print("In gold-due-dev now:", count_rows(db))
        if "--reset" not in sys.argv[1:]:
            print(
                "Nothing changed. Add --reset to delete these rows and write the demo shop again."
            )
            return 0
        print("After the reset:    ", replace_demo_data(db))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
