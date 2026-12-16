import re

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Customer

# Any fixed number works; it only has to be the same in every instance.
_CUSTOMER_CODE_LOCK = 7_301_001


def next_customer_code(db: Session) -> str:
    """Next display number ("1", "2", "3"...), one above the highest existing one.

    Holds a lock until the transaction ends, so two customers created at the same time,
    even on two server instances, get different numbers.
    """
    db.execute(select(func.pg_advisory_xact_lock(_CUSTOMER_CODE_LOCK)))
    highest = 0
    for code in db.scalars(select(Customer.customer_code)):
        # Leading digits only, like parseInt: "12A" counts as 12, "VIP" is skipped.
        if code and (match := re.match(r"\s*\+?(\d+)", code, re.ASCII)):
            highest = max(highest, int(match[1]))
    return str(highest + 1)
