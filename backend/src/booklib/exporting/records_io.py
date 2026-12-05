"""A book's reading log, loans and quotes in ``.codex`` archives (docs/design/book-records.md).

Export writes every record. Import adds the records whose id the book does not have yet (like
price history: nothing local is overwritten), then lets the book's mirrored fields follow its
log; an archive from before the log builds it from ``read_status`` / dates and ``lent_to``."""

import uuid
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.exporting import format as fmt
from booklib.models import Book, Loan, Quote, Reading
from booklib.models.enums import ReadingOutcome, ReadStatus
from booklib.services import loans, reading_log

Row = Reading | Loan | Quote
KINDS: tuple[tuple[str, Any, Any], ...] = (
    ("readings", Reading, fmt.ReadingRecord),
    ("loans", Loan, fmt.LoanRecord),
    ("quotes", Quote, fmt.QuoteRecord),
)
Grouped = dict[uuid.UUID, dict[str, list[Any]]]
_ORDER: dict[str, Callable[[Any], Any]] = {
    "readings": reading_log.order_key,
    "loans": lambda r: (r.lent_on is not None, r.lent_on, r.created_at),
    "quotes": lambda r: r.created_at,
}


async def for_export(session: AsyncSession, book_ids: Sequence[uuid.UUID]) -> Grouped:
    """``{book_id: {"readings": [...], "loans": [...], "quotes": [...]}}`` in the book page's
    order."""
    rows: Grouped = {book_id: {name: [] for name, _, _ in KINDS} for book_id in book_ids}
    for name, model, _ in KINDS:
        for row in await session.scalars(select(model).where(model.book_id.in_(book_ids))):
            rows[row.book_id][name].append(row)
    return {
        book_id: {
            name: [
                record.model_validate(r, from_attributes=True)
                for r in sorted(children[name], key=_ORDER[name])
            ]
            for name, _, record in KINDS
        }
        for book_id, children in rows.items()
    }


@dataclass
class RecordChildren:
    """The records of an archive line that a book does not have yet."""

    readings: list[fmt.ReadingRecord] = field(default_factory=list)
    loans: list[fmt.LoanRecord] = field(default_factory=list)
    quotes: list[fmt.QuoteRecord] = field(default_factory=list)

    def __bool__(self) -> bool:
        return bool(self.readings or self.loans or self.quotes)


async def _known(session: AsyncSession, model: Any, book_id: uuid.UUID | None) -> set[uuid.UUID]:
    if book_id is None:
        return set()
    return set(await session.scalars(select(model.id).where(model.book_id == book_id)))


def _fresh(records: Sequence[Any], known: set[uuid.UUID]) -> list[Any]:
    fresh = []
    for record in records:
        if record.id is not None and record.id in known:
            continue
        if record.id is not None:
            known.add(record.id)
        fresh.append(record)
    return fresh


async def to_add(
    session: AsyncSession, book_id: uuid.UUID | None, record: fmt.BookRecord
) -> RecordChildren:
    """What of the line's records the book (None: a new book) does not have yet."""
    return RecordChildren(
        _fresh(record.readings or [], await _known(session, Reading, book_id)),
        _fresh(record.loans or [], await _known(session, Loan, book_id)),
        _fresh(record.quotes, await _known(session, Quote, book_id)),
    )


async def _taken(session: AsyncSession, model: Any, records: Sequence[Any]) -> set[uuid.UUID]:
    ids = [r.id for r in records if r.id is not None]
    if not ids:
        return set()
    return set(await session.scalars(select(model.id).where(model.id.in_(ids))))


def _row(model: Any, book_id: uuid.UUID, record: Any, taken: set[uuid.UUID]) -> Row:
    keep_id = record.id is not None and record.id not in taken
    row = model(
        id=record.id if keep_id else uuid.uuid4(),
        book_id=book_id,
        **record.model_dump(exclude={"id", "created_at", "updated_at"}),
    )
    for stamp in ("created_at", "updated_at"):
        if getattr(record, stamp) is not None:
            setattr(row, stamp, getattr(record, stamp))
    return row


async def _one_open(
    session: AsyncSession,
    model: Any,
    book_id: uuid.UUID,
    rows: list[Any],
    is_open: Callable[[Any], bool],
) -> tuple[list[Any], int]:
    """At most one open read / loan per book: open ones beyond the first (the book's own counts)
    are left out."""
    open_condition = (
        Reading.outcome == ReadingOutcome.reading
        if model is Reading
        else Loan.returned_on.is_(None)
    )
    seen = (
        await session.scalars(select(model.id).where(model.book_id == book_id, open_condition))
    ).first() is not None
    kept, dropped = [], 0
    for row in rows:
        if is_open(row) and seen:
            dropped += 1
            continue
        seen = seen or is_open(row)
        kept.append(row)
    return kept, dropped


async def insert(session: AsyncSession, book_id: uuid.UUID, children: RecordChildren) -> list[str]:
    """Insert the records; returns a warning per entry that had to be left out."""
    warnings: list[str] = []
    for name, model, _ in KINDS:
        records: list[Any] = getattr(children, name)
        taken = await _taken(session, model, records)
        rows = [_row(model, book_id, r, taken) for r in records]
        if model is Reading:
            rows, dropped = await _one_open(
                session, model, book_id, rows, lambda r: r.outcome == ReadingOutcome.reading
            )
            warnings += ["a second read going on was left out"] * dropped
        elif model is Loan:
            rows, dropped = await _one_open(
                session, model, book_id, rows, lambda r: r.returned_on is None
            )
            warnings += ["a second open loan was left out"] * dropped
        session.add_all(rows)
    await session.flush()
    return warnings


async def settle(session: AsyncSession, book_id: uuid.UUID, record: fmt.BookRecord) -> None:
    """Let the book's mirrored fields follow its records, or (older archive) build the records
    from those fields."""
    book = await session.get(Book, book_id, populate_existing=True)
    if book is None:
        return
    if record.readings is None:
        await reading_log.reconcile(session, book)
    else:
        page = book.current_page
        await reading_log.mirror(session, book, unread=book.read_status == ReadStatus.unread)
        if book.read_status == ReadStatus.reading:
            book.current_page = page
    if record.loans is None:
        await loans.reconcile(session, book)
    else:
        await loans.mirror(session, book)
    await session.flush()
