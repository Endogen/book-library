"""Reading status transitions and the dates that go with them (pure)."""

from datetime import date

from booklib.errors import ValidationFailed
from booklib.models.enums import ReadStatus


def reading_dates(
    status: ReadStatus,
    *,
    today: date,
    current_started: date | None,
    started: date | None = None,
    finished: date | None = None,
) -> dict[str, date | None]:
    """``started_date`` / ``read_date`` to store for ``status``.

    reading   -> started = given, else already stored, else today; not finished
    read      -> finished = given, else today; started = given or stored (never invented)
    abandoned -> keeps the start date, no finish date
    unread    -> both cleared (a fresh start)
    """
    start = started or current_started
    if status is ReadStatus.unread:
        return {"started_date": None, "read_date": None}
    if status is ReadStatus.reading:
        return {"started_date": start or today, "read_date": None}
    if status is ReadStatus.abandoned:
        return {"started_date": start, "read_date": None}
    end = finished or today
    if start is not None and end < start:
        raise ValidationFailed(
            f"read_date {end} is before started_date {start}", code="invalid_dates"
        )
    return {"started_date": start, "read_date": end}
