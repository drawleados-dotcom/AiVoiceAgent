"""Small in-process limiter for failed sign-in attempts.

Single-process only; put a shared store (e.g. Redis) behind this interface if the
backend is ever scaled to multiple workers.
"""

import threading
import time
from collections import defaultdict, deque

from app.core.errors import AppError

_WINDOW_SECONDS = 15 * 60
_MAX_FAILURES = 5

_failures: dict[str, deque[float]] = defaultdict(deque)
_lock = threading.Lock()


def _prune(key: str, now: float) -> deque[float]:
    q = _failures[key]
    while q and now - q[0] > _WINDOW_SECONDS:
        q.popleft()
    return q


def check(key: str) -> None:
    now = time.monotonic()
    with _lock:
        q = _prune(key, now)
        if len(q) >= _MAX_FAILURES:
            retry = int(_WINDOW_SECONDS - (now - q[0])) + 1
            raise AppError(
                429,
                "rate_limited",
                "Too many failed attempts. Try again later.",
                {"retry_after_seconds": retry},
            )


def record_failure(key: str) -> None:
    with _lock:
        _prune(key, time.monotonic()).append(time.monotonic())


def reset(key: str) -> None:
    with _lock:
        _failures.pop(key, None)
