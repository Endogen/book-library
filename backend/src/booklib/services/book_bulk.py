"""Edits over many books in ONE transaction: tags (REST and MCP share them) and deletion.

Tag rule (the one place it is decided): a tag is matched case-insensitively (``str.casefold``,
the same comparison the providers' normaliser uses for categories and authors), surrounding
whitespace is dropped, and a spelling a book already has is kept. Removals apply before
additions, so a tag named in both ends up present. No FastAPI imports.
"""

import uuid
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ValidationFailed
from booklib.models import Book

MAX_BULK_IDS = 10_000
MAX_TAGS_PER_BOOK = 200  # the limit of ``StrList`` on a single book


def clean_tags(tags: Iterable[str]) -> list[str]:
    """Stripped, blank-free, de-duplicated ignoring case (the first spelling wins)."""
    seen: dict[str, str] = {}
    for tag in tags:
        stripped = tag.strip()
        if stripped:
            seen.setdefault(stripped.casefold(), stripped)
    return list(seen.values())


def merge_tags(current: list[str], additions: Iterable[str]) -> list[str]:
    """Add ``additions`` (case-insensitively new ones only), keeping the existing order."""
    known = {tag.casefold() for tag in current}
    fresh = [tag for tag in clean_tags(additions) if tag.casefold() not in known]
    return [*current, *fresh]


def drop_tags(current: list[str], removals: Iterable[str]) -> list[str]:
    gone = {tag.casefold() for tag in clean_tags(removals)}
    return [tag for tag in current if tag.casefold() not in gone]


def edit_tag_list(current: list[str], add: Iterable[str], remove: Iterable[str]) -> list[str]:
    return merge_tags(drop_tags(current, remove), add)


@dataclass(frozen=True)
class TagOutcome:
    book: Book
    changed: bool


@dataclass(frozen=True)
class TagEditResult:
    """``outcomes`` follow the request order (duplicates once); unknown ids are ``missing``."""

    outcomes: list[TagOutcome] = field(default_factory=list)
    missing: list[uuid.UUID] = field(default_factory=list)

    @property
    def changed(self) -> int:
        return sum(1 for outcome in self.outcomes if outcome.changed)


@dataclass(frozen=True)
class DeleteResult:
    deleted: list[uuid.UUID]
    missing: list[uuid.UUID]


def _unique(ids: Sequence[uuid.UUID]) -> list[uuid.UUID]:
    unique = list(dict.fromkeys(ids))
    if len(unique) > MAX_BULK_IDS:
        raise ValidationFailed(
            f"At most {MAX_BULK_IDS} books per bulk edit; split the request",
            code="too_many_ids",
            details={"max": MAX_BULK_IDS, "given": len(unique)},
        )
    return unique


async def _load_for_update(session: AsyncSession, ids: list[uuid.UUID]) -> dict[uuid.UUID, Book]:
    rows = await session.scalars(select(Book).where(Book.id.in_(ids)).with_for_update())
    return {book.id: book for book in rows}


def _retag(book: Book, add: list[str], remove: list[str]) -> TagOutcome:
    tags = edit_tag_list(book.tags, add, remove)
    if tags == book.tags:
        return TagOutcome(book, changed=False)
    if len(tags) > MAX_TAGS_PER_BOOK:
        raise ValidationFailed(
            f"'{book.title}' would have more than {MAX_TAGS_PER_BOOK} tags; nothing was changed",
            code="too_many_tags",
            details={"book_id": str(book.id), "max": MAX_TAGS_PER_BOOK},
        )
    book.tags = tags
    return TagOutcome(book, changed=True)


async def edit_tags(
    session: AsyncSession,
    ids: Sequence[uuid.UUID],
    add: Iterable[str] = (),
    remove: Iterable[str] = (),
) -> TagEditResult:
    """Add and/or remove tags on every listed book in one transaction (all or nothing).

    Books the edit would not change are left alone (their ``updated_at`` stays)."""
    unique = _unique(ids)
    additions, removals = clean_tags(add), clean_tags(remove)
    books = await _load_for_update(session, unique)
    try:
        outcomes = [
            _retag(books[book_id], additions, removals) for book_id in unique if book_id in books
        ]
    except ValidationFailed:
        await session.rollback()
        raise
    await session.commit()
    return TagEditResult(outcomes, [book_id for book_id in unique if book_id not in books])


async def delete_books(session: AsyncSession, ids: Sequence[uuid.UUID]) -> DeleteResult:
    """Delete every listed book (files and price history cascade) in one transaction.

    Unknown ids are reported as ``missing``, not an error, so a retry after a timeout is safe."""
    unique = _unique(ids)
    statement = delete(Book).where(Book.id.in_(unique)).returning(Book.id)
    deleted = set((await session.scalars(statement)).all())
    await session.commit()
    return DeleteResult(
        deleted=[book_id for book_id in unique if book_id in deleted],
        missing=[book_id for book_id in unique if book_id not in deleted],
    )
