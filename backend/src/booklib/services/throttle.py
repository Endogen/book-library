"""In-memory per-key failure throttle (used for login brute-force protection)."""

import math
import time
from collections import deque
from collections.abc import Callable

from booklib.errors import TooManyRequests

DEFAULT_MAX_KEYS = 10_000


class LoginThrottle:
    """Counts failures per key inside a sliding window. Memory is bounded: ``_failures`` is kept
    in order of each key's latest failure, so expired keys leave from the front and, when more
    than ``max_keys`` are live at once (an attacker rotating keys), the least recently failed
    ones are dropped first."""

    def __init__(
        self,
        max_attempts: int,
        window_s: int,
        clock: Callable[[], float] = time.monotonic,
        max_keys: int = DEFAULT_MAX_KEYS,
    ) -> None:
        if max_keys < 1:
            raise ValueError("max_keys must be at least 1")
        self._max = max_attempts
        self._window = window_s
        self._clock = clock
        self._max_keys = max_keys
        self._failures: dict[str, deque[float]] = {}

    @property
    def tracked_keys(self) -> int:
        return len(self._failures)

    def _recent(self, key: str) -> deque[float]:
        failures = self._failures.get(key)
        if failures is None:
            return deque()
        cutoff = self._clock() - self._window
        while failures and failures[0] <= cutoff:
            failures.popleft()
        if not failures:
            del self._failures[key]
        return failures

    def _evict(self) -> None:
        cutoff = self._clock() - self._window
        while self._failures:
            oldest = next(iter(self._failures))
            if len(self._failures) <= self._max_keys and self._failures[oldest][-1] > cutoff:
                return
            del self._failures[oldest]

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
        failures = self._recent(key)
        failures.append(self._clock())
        self._failures.pop(key, None)
        self._failures[key] = failures  # re-inserted last: the dict stays ordered by recency
        self._evict()

    def reserve(self, key: str) -> None:
        """Check and count one attempt in a single step, before the (slow) verification runs, so
        concurrent requests cannot all pass ``check`` first. A success then calls ``reset``."""
        self.check(key)
        self.record_failure(key)

    def reset(self, key: str) -> None:
        self._failures.pop(key, None)
