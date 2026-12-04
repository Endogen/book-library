"""The login throttle: windowed failure counts, and a bounded memory under rotating keys."""

import pytest

from booklib.errors import TooManyRequests
from booklib.services.throttle import LoginThrottle


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def blocked(throttle: LoginThrottle, key: str) -> bool:
    try:
        throttle.check(key)
    except TooManyRequests:
        return True
    return False


def test_a_key_is_blocked_after_max_failures_until_the_window_passes() -> None:
    clock = Clock()
    throttle = LoginThrottle(2, 60, clock=clock)
    for _ in range(2):
        throttle.record_failure("a")
    assert blocked(throttle, "a")
    assert not blocked(throttle, "b")
    clock.now += 61
    assert not blocked(throttle, "a")


def test_reset_forgets_a_key() -> None:
    throttle = LoginThrottle(1, 60)
    throttle.record_failure("a")
    throttle.reset("a")
    assert not blocked(throttle, "a")


def test_checking_unknown_keys_stores_nothing() -> None:
    throttle = LoginThrottle(1, 60)
    for n in range(100):
        throttle.check(f"probe-{n}")
    assert throttle.tracked_keys == 0


def test_expired_keys_are_dropped_as_new_failures_arrive() -> None:
    clock = Clock()
    throttle = LoginThrottle(5, 60, clock=clock)
    for n in range(50):
        throttle.record_failure(f"old-{n}")
    clock.now += 61
    throttle.record_failure("fresh")
    assert throttle.tracked_keys == 1


def test_rotating_keys_never_grow_memory_past_the_cap() -> None:
    clock = Clock()
    throttle = LoginThrottle(5, 900, clock=clock, max_keys=100)
    for n in range(10_000):
        clock.now += 0.001  # all inside one window: only the cap can bound it
        throttle.record_failure(f"198.51.100.{n}")
        assert throttle.tracked_keys <= 100


def test_the_cap_evicts_the_least_recently_failed_key() -> None:
    clock = Clock()
    throttle = LoginThrottle(1, 900, clock=clock, max_keys=3)
    for key in ("a", "b", "c"):
        clock.now += 1
        throttle.record_failure(key)
    clock.now += 1
    throttle.record_failure("a")  # a is the most recent again, b is now the oldest
    clock.now += 1
    throttle.record_failure("d")
    assert throttle.tracked_keys == 3
    assert blocked(throttle, "a")
    assert blocked(throttle, "c")
    assert blocked(throttle, "d")
    assert not blocked(throttle, "b")


def test_the_cap_must_be_positive() -> None:
    with pytest.raises(ValueError):
        LoginThrottle(5, 60, max_keys=0)


def test_reserve_counts_the_attempt_before_it_is_verified() -> None:
    throttle = LoginThrottle(2, 60)
    throttle.reserve("a")
    throttle.reserve("a")
    with pytest.raises(TooManyRequests):
        throttle.reserve("a")
    throttle.reset("a")  # a success clears the reservations
    throttle.reserve("a")
