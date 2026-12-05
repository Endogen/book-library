"""A book's reads, and the book fields that mirror the latest one (docs/design/book-records.md).

``books.read_status`` / ``started_date`` / ``read_date`` / ``current_page`` are never set by hand:
``mirror`` derives them from the log after every change. Writes to those fields (the book form,
``PATCH /books``, ``set_reading_status``, imports) become changes to the log in ``apply_status``.
"""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ConflictError, NotFoundError, ValidationFailed
from booklib.models import Book, Reading
from booklib.models.enums import ReadingOutcome, ReadStatus
from booklib.schemas.book_records import ReadingCreate, ReadingUpdate

READING_FIELDS = ("read_status", "started_date", "read_date", "current_page")
_MISSING: Any = object()


def order_key(reading: Reading) -> tuple[bool, date, Any]:
    """Reading order: the open read last; the others by date (an undated one where it was
    entered)."""
    when = reading.started_on or reading.finished_on or reading.created_at.date()
    return reading.outcome == ReadingOutcome.reading, when, reading.created_at


async def readings_of(session: AsyncSession, book_id: uuid.UUID) -> list[Reading]:
    rows = await session.scalars(select(Reading).where(Reading.book_id == book_id))
    return sorted(rows, key=order_key)


def _check_dates(reading: Reading) -> None:
    if reading.outcome == ReadingOutcome.reading and reading.finished_on is not None:
        raise ValidationFailed(
            "A read that is still going on has no finish date", code="open_read_finished"
        )
    if reading.started_on and reading.finished_on and reading.finished_on < reading.started_on:
        raise ValidationFailed(
            f"finished_on {reading.finished_on} is before started_on {reading.started_on}",
            code="invalid_dates",
        )


async def mirror(session: AsyncSession, book: Book, *, unread: bool = False) -> None:
    """Derive the book's reading fields from its log. ``unread`` keeps a book back on the to-read
    pile although it has finished reads (the only state the log alone cannot express)."""
    await session.flush()
    readings = await readings_of(session, book.id)
    latest = readings[-1] if readings else None
    if unread or latest is None:
        book.read_status = ReadStatus.unread
    else:
        book.read_status = ReadStatus(latest.outcome.value)
    shown = latest if book.read_status != ReadStatus.unread else None  # unread shows no dates
    book.started_date = shown.started_on if shown else None
    book.read_date = shown.finished_on if shown else None
    if book.read_status != ReadStatus.reading:
        book.current_page = None


def _set_dates(reading: Reading, started: Any, finished: Any) -> None:
    if started is not _MISSING:
        reading.started_on = started
    if finished is not _MISSING:
        reading.finished_on = finished


def _new(book: Book, status: ReadStatus, started: Any, finished: Any) -> Reading:
    return Reading(
        book_id=book.id,
        outcome=ReadingOutcome(status.value),
        started_on=None if started is _MISSING else started,
        finished_on=None if finished is _MISSING else finished,
    )


async def _close_or_add(
    session: AsyncSession,
    book: Book,
    readings: list[Reading],
    change: tuple[ReadStatus, ReadStatus],
    dates: tuple[Any, Any],
) -> Reading:
    """``read`` / ``abandoned``: close the open read, edit the latest one, or add a read."""
    status, previous = change
    open_read = next((r for r in readings if r.outcome == ReadingOutcome.reading), None)
    target = open_read or (readings[-1] if readings and status == previous else None)
    if target is None:
        target = _new(book, status, *dates)
        session.add(target)
        return target
    if target is open_read and dates[1] is _MISSING:
        target.finished_on = None
    target.outcome = ReadingOutcome(status.value)
    _set_dates(target, *dates)
    return target


async def _apply(
    session: AsyncSession,
    book: Book,
    status: ReadStatus,
    previous: ReadStatus,
    dates: tuple[Any, Any],
) -> Reading | None:
    readings = await readings_of(session, book.id)
    open_read = next((r for r in readings if r.outcome == ReadingOutcome.reading), None)
    if status == ReadStatus.unread:
        if open_read is not None:
            await session.delete(open_read)
        return None
    if status == ReadStatus.reading:
        if open_read is None:
            open_read = _new(book, status, dates[0], _MISSING)
            session.add(open_read)
        else:
            _set_dates(open_read, dates[0], _MISSING)
        return open_read
    return await _close_or_add(session, book, readings, (status, previous), dates)


async def apply_status(
    session: AsyncSession, book: Book, values: dict[str, Any], previous: ReadStatus
) -> None:
    """Turn a write of the book's reading fields (any of ``READING_FIELDS``) into the log.

    ``book`` must be flushed (it needs its id) and still carry its other new values; ``previous``
    is its ``read_status`` before this write. See the design file for the rules."""
    status = ReadStatus(values.get("read_status", previous))
    dates = (values.get("started_date", _MISSING), values.get("read_date", _MISSING))
    touched = await _apply(session, book, status, previous, dates)
    if touched is not None:
        _check_dates(touched)
    await mirror(session, book, unread=status == ReadStatus.unread)
    page = values.get("current_page")
    if page is not None and book.read_status == ReadStatus.reading:
        book.current_page = page


# --- the log's own routes


def _not_found() -> NotFoundError:
    return NotFoundError("Reading not found", code="reading_not_found")


async def _get(session: AsyncSession, book_id: uuid.UUID, reading_id: uuid.UUID) -> Reading:
    reading = await session.get(Reading, reading_id)
    if reading is None or reading.book_id != book_id:
        raise _not_found()
    return reading


async def _guard_one_open(session: AsyncSession, reading: Reading) -> None:
    if reading.outcome != ReadingOutcome.reading:
        return
    statement = select(Reading.id).where(
        Reading.book_id == reading.book_id, Reading.outcome == ReadingOutcome.reading
    )
    if reading.id is not None:
        statement = statement.where(Reading.id != reading.id)
    with session.no_autoflush:  # before the unique index sees the second open read
        other = (await session.scalars(statement)).first()
    if other is not None:
        raise ConflictError("This book is already being read", code="reading_open")


async def _save(session: AsyncSession, book: Book, reading: Reading) -> Reading:
    _check_dates(reading)
    await _guard_one_open(session, reading)
    await mirror(session, book)
    await session.commit()
    await session.refresh(reading)
    return reading


async def add(session: AsyncSession, book: Book, data: ReadingCreate) -> Reading:
    reading = Reading(book_id=book.id, **data.model_dump())
    session.add(reading)
    return await _save(session, book, reading)


async def update(
    session: AsyncSession, book: Book, reading_id: uuid.UUID, patch: ReadingUpdate
) -> Reading:
    reading = await _get(session, book.id, reading_id)
    for field, value in patch.model_dump(exclude_unset=True).items():
        setattr(reading, field, value)
    return await _save(session, book, reading)


async def remove(session: AsyncSession, book: Book, reading_id: uuid.UUID) -> None:
    await session.delete(await _get(session, book.id, reading_id))
    await mirror(session, book)
    await session.commit()


async def reconcile(session: AsyncSession, book: Book) -> None:
    """Make the log agree with the book's own reading fields, changing as little as possible
    (a book from an archive written before the log existed, or a CSV row). Dates without a
    status say what happened: a finish date means read, a start date alone means reading."""
    if book.read_status == ReadStatus.unread and (book.started_date or book.read_date):
        book.read_status = ReadStatus.read if book.read_date else ReadStatus.reading
    readings = await readings_of(session, book.id)
    latest = readings[-1] if readings else None
    if latest is not None and (latest.outcome.value, latest.started_on, latest.finished_on) == (
        book.read_status.value,
        book.started_date,
        book.read_date,
    ):
        return
    previous = ReadStatus(latest.outcome.value) if latest else ReadStatus.unread
    values: dict[str, Any] = {"read_status": book.read_status, "current_page": book.current_page}
    if book.read_status != ReadStatus.unread:
        values["started_date"] = book.started_date
    if book.read_status not in (ReadStatus.unread, ReadStatus.reading):
        values["read_date"] = book.read_date
    await apply_status(session, book, values, previous)
