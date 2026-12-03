"""Delete images no book references any more (replaced covers, deleted books, abandoned uploads).

Nothing deletes an ``images`` row when its last reference goes away, so storage only grows. This is
the sweep that reclaims it. Two things keep it from ever removing an image someone is about to use:

* a grace period: uploads create the image row *before* the book references it, and a re-upload of
  known bytes refreshes ``created_at`` (see ``images.store_image``); only rows older than the grace
  period are candidates;
* ``FOR UPDATE SKIP LOCKED``: a book that is being saved with a reference holds a key-share lock on
  the image row, so that row is skipped instead of being deleted (which would null the reference).
"""

from dataclasses import dataclass
from datetime import timedelta

from sqlalchemy import Column, ColumnElement, and_, delete, exists, func, literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Base, Image

DEFAULT_GRACE = timedelta(hours=1)


@dataclass(frozen=True)
class CleanupResult:
    images: int
    bytes: int


def referencing_columns() -> list[Column]:
    """Every column that is a foreign key to ``images.id`` (found, not listed, so a new reference
    such as a gallery photo is protected automatically)."""
    return [
        key.parent
        for table in Base.metadata.tables.values()
        for key in table.foreign_keys
        if key.column is Image.__table__.c.id
    ]


def _unreferenced() -> list[ColumnElement[bool]]:
    return [
        ~exists(select(literal(1)).where(column == Image.id)) for column in referencing_columns()
    ]


def _candidates(grace: timedelta) -> ColumnElement[bool]:
    return and_(Image.created_at < func.now() - grace, *_unreferenced())


async def count_orphans(session: AsyncSession, grace: timedelta = DEFAULT_GRACE) -> CleanupResult:
    """What ``delete_orphans`` would remove right now."""
    row = (
        await session.execute(
            select(func.count(), func.coalesce(func.sum(func.length(Image.data)), 0)).where(
                _candidates(grace)
            )
        )
    ).one()
    return CleanupResult(int(row[0]), int(row[1]))


async def delete_orphans(session: AsyncSession, grace: timedelta = DEFAULT_GRACE) -> CleanupResult:
    """Delete the unreferenced images older than ``grace`` and commit."""
    locked = select(Image.id).where(_candidates(grace)).with_for_update(skip_locked=True)
    deleted = (
        await session.execute(
            delete(Image).where(Image.id.in_(locked)).returning(func.length(Image.data))
        )
    ).scalars()
    sizes = list(deleted)
    await session.commit()
    return CleanupResult(len(sizes), sum(sizes))
