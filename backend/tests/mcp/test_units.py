"""Pure helpers: rate limiter, reading dates, reply shaping, error translation."""

from datetime import date

import pytest

from booklib.errors import ConflictError, NotFoundError, ValidationFailed
from booklib.mcp.caller import ANONYMOUS, LOCAL, caller_of
from booklib.mcp.errors import from_app_error
from booklib.mcp.ratelimit import RateLimiter
from booklib.mcp.reading import reading_dates
from booklib.mcp.reply import ActionableError, compact, reply
from booklib.models.enums import ReadStatus
from tests.mcp.support import text_block

TODAY = date(2026, 12, 2)
EARLIER = date(2026, 1, 5)


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def test_rate_limiter_allows_the_limit_then_reports_seconds_to_wait() -> None:
    clock = Clock()
    limiter = RateLimiter(3, 60, clock)
    assert [limiter.hit("a") for _ in range(3)] == [None, None, None]
    assert limiter.hit("a") == 60
    clock.now += 45
    assert limiter.hit("a") == 15


def test_rate_limiter_window_slides_and_keys_are_independent() -> None:
    clock = Clock()
    limiter = RateLimiter(1, 10, clock)
    assert limiter.hit("a") is None
    assert limiter.hit("b") is None
    assert limiter.hit("a") is not None
    clock.now += 10
    assert limiter.hit("a") is None


def test_rate_limiter_zero_means_unlimited() -> None:
    limiter = RateLimiter(0)
    assert all(limiter.hit("a") is None for _ in range(1000))


@pytest.mark.parametrize(
    ("status", "started", "finished", "current", "expected"),
    [
        (ReadStatus.reading, None, None, None, (TODAY, None)),
        (ReadStatus.reading, None, None, EARLIER, (EARLIER, None)),
        (ReadStatus.reading, EARLIER, None, None, (EARLIER, None)),
        (ReadStatus.read, None, None, None, (None, TODAY)),
        (ReadStatus.read, None, None, EARLIER, (EARLIER, TODAY)),
        (ReadStatus.read, None, EARLIER, None, (None, EARLIER)),
        (ReadStatus.abandoned, None, None, EARLIER, (EARLIER, None)),
        (ReadStatus.unread, None, None, EARLIER, (None, None)),
    ],
)
def test_reading_dates_per_status(
    status: ReadStatus,
    started: date | None,
    finished: date | None,
    current: date | None,
    expected: tuple[date | None, date | None],
) -> None:
    result = reading_dates(
        status, today=TODAY, current_started=current, started=started, finished=finished
    )
    assert (result["started_date"], result["read_date"]) == expected


def test_reading_dates_refuses_a_finish_before_the_start() -> None:
    with pytest.raises(ValidationFailed):
        reading_dates(
            ReadStatus.read, today=TODAY, current_started=TODAY, started=None, finished=EARLIER
        )


def test_compact_drops_none_recursively_but_keeps_false_zero_and_empty_strings_of_lists() -> None:
    assert compact({"a": None, "b": 0, "c": False, "d": [{"x": None, "y": 1}], "e": []}) == {
        "b": 0,
        "c": False,
        "d": [{"y": 1}],
        "e": [],
    }


def test_reply_has_a_summary_line_and_compact_json_text() -> None:
    result = reply("Two books", count=2, skipped=None)
    assert result.structured_content == {"summary": "Two books", "count": 2}
    assert text_block(result.content[0]) == 'Two books\n{"count":2}'
    assert text_block(reply("Just text").content[0]) == "Just text"


def test_actionable_error_lists_valid_values_and_next_step() -> None:
    error = ActionableError("Bad status", valid=["b", "a"], next_step="call list_facets")
    assert str(error) == "Bad status. Valid values: a, b. Next: call list_facets."


def test_service_errors_get_a_next_step_and_the_existing_book_id() -> None:
    missing = from_app_error(NotFoundError("Book not found", code="book_not_found"))
    assert "search_books" in str(missing)
    clash = from_app_error(
        ConflictError("Barcode exists", code="barcode_exists", details={"book_id": "abc"})
    )
    assert "abc" in str(clash) and "get_book" in str(clash)


def test_a_message_without_an_http_request_is_anonymous_unless_the_transport_says_otherwise() -> (
    None
):
    """Fail closed: only the stdio entry point may vouch for a request-less caller."""
    assert caller_of(None) is ANONYMOUS
    assert caller_of(None, fallback=LOCAL) is LOCAL
    assert not caller_of(None).may_write
    assert not caller_of(None).is_owner
