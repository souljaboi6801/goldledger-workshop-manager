"""cuid-style IDs. Prisma generated these in the app, so the database has no default."""

import secrets
import threading
import time

_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz"
_BLOCK = 36**4

_lock = threading.Lock()
_last_ms = 0
_counter = 0


def _base36(number: int, width: int) -> str:
    digits = ""
    while number:
        number, remainder = divmod(number, 36)
        digits = _ALPHABET[remainder] + digits
    return digits.rjust(width, "0")


_FINGERPRINT = _base36(secrets.randbelow(_BLOCK), 4)


def new_cuid() -> str:
    """Return a 25-char cuid: c + time(8) + counter(4) + process(4) + random(8).

    IDs from one process always sort in creation order. The "primary row = lowest id"
    rule for multi-item bills depends on that.
    """
    global _last_ms, _counter
    with _lock:
        now = time.time_ns() // 1_000_000
        if now > _last_ms:
            _last_ms, _counter = now, 0
        else:
            _counter += 1
            if _counter == _BLOCK:
                _last_ms, _counter = _last_ms + 1, 0
        ms, count = _last_ms, _counter
    random_part = _base36(secrets.randbelow(_BLOCK**2), 8)
    return f"c{_base36(ms, 8)}{_base36(count, 4)}{_FINGERPRINT}{random_part}"
