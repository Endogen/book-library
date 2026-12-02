"""In-memory per-key failure throttle (used for login brute-force protection)."""

import math
import time
from collections import defaultdict, deque
from collections.abc import Callable

from booklib.errors import TooManyRequests


class LoginThrottle:
    def __init__(
        self, max_attempts: int, window_s: int, clock: Callable[[], float] = time.monotonic
    ) -> None:
        self._max = max_attempts
        self._window = window_s
        self._clock = clock
        self._failures: dict[str, deque[float]] = defaultdict(deque)

    def _recent(self, key: str) -> deque[float]:
        failures = self._failures[key]
        cutoff = self._clock() - self._window
        while failures and failures[0] <= cutoff:
            failures.popleft()
        if not failures:
            self._failures.pop(key, None)
        return failures

    def check(self, key: str) -> None:
        failures = self._recent(key)
        if len(failures) < self._max:
            return
        retry_after = max(1, math.ceil(failures[0] + self._window - self._clock()))
        raise TooManyRequests(
            f"Too many failed login attempts. Try again in {retry_after} seconds.",
            details={"retry_after_s": retry_after},
            headers={"Retry-After": str(retry_after)},
        )

    def record_failure(self, key: str) -> None:
        self._recent(key)
        self._failures[key].append(self._clock())

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)
