"""Restore the wishlist of an archive (``wishlist.jsonl``), after its books, by the books' rules.

* identity: the preserved ``id`` (unless it belongs to a wish with another barcode), else the
  barcode, else the normalised title + first author (``matching.LibraryIndex`` over the wishes);
* ``strategy`` skip / update with the books' merge rules (``merge.plan_merge``), cover included;
* a wish whose barcode is owned (already in the library, or one of the archive's books just
  imported) is not restored: skipped with a warning, because the wishlist never holds an owned
  barcode;
* one savepoint per wish, the same commit batches as the books, and a dry run takes the same
  decisions without writing.
"""

import uuid
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any

from sqlalchemy.exc import DataError, IntegrityError

from booklib.exporting import format as fmt
from booklib.exporting import merge
from booklib.exporting.importer import (
    Action,
    Run,
    commit_if_due,
    database_message,
    drop_barcode_clash,
    id_collision,
    image_changes,
    image_columns,
    image_refs_of,
    write_update,
)
from booklib.exporting.matching import LibraryIndex
from booklib.exporting.records import (
    WISH_COLUMNS,
    WISH_IMAGE_REFS,
    insert_values,
    latest,
    record_attributes,
    row_attributes,
)
from booklib.models import WishlistItem
from booklib.schemas.transfer import (
    ImportConflict,
    LineIssue,
    Strategy,
    WishlistImportCounts,
)

COUNTERS = {"import": "imported", "update": "updated", "skip": "skipped"}


@dataclass
class WishRun:
    run: Run  # the books' run: session, options, image cache, result and the books' index
    wishes: LibraryIndex
    counts: WishlistImportCounts


def _issue(line: int, message: str) -> LineIssue:
    return LineIssue(line=line, message=f"{fmt.WISHLIST}: {message}")


def _owned_by(w: WishRun, record: fmt.WishRecord) -> str | None:
    owner = w.run.index.barcodes.get(record.barcode or "")
    return None if owner is None else str(owner)


async def _create(w: WishRun, line: int, record: fmt.WishRecord) -> Action:
    run = w.run
    if (conflict := id_collision(w.wishes, record)) is not None:
        run.result.conflicts.append(conflict)
    item_id = w.wishes.fresh_id(record.id)
    if not run.options.dry_run:
        columns = await image_columns(run, line, {"cover_image": record.cover_image})
        async with run.session.begin_nested():
            values = insert_values(record, WISH_COLUMNS)
            run.session.add(WishlistItem(id=item_id, **values, **columns))
            await run.session.flush()
    w.wishes.add(item_id, record.barcode, record.title, record.authors)
    await commit_if_due(run)
    return "import"


async def _existing(w: WishRun, item_id: uuid.UUID) -> tuple[WishlistItem, dict[str, Any]]:
    session = w.run.session
    item = await session.get(WishlistItem, item_id, populate_existing=True)
    assert item is not None, "the index only knows wishes that exist"
    refs = await image_refs_of(session, item, WISH_IMAGE_REFS)
    return item, row_attributes(item, WISH_COLUMNS) | refs


def _incoming(record: fmt.WishRecord) -> dict[str, Any]:
    return record_attributes(record, WISH_COLUMNS, WISH_IMAGE_REFS)


async def _skip(w: WishRun, record: fmt.WishRecord, item_id: uuid.UUID) -> Action:
    item, existing = await _existing(w, item_id)
    differing = merge.plan_merge(
        existing, _incoming(record), incoming_newer=True, fields=merge.WISH_MERGE_FIELDS
    )
    if differing:
        w.run.result.conflicts.append(
            ImportConflict(
                title=record.title,
                reason=f"already on the wishlist with different {', '.join(sorted(differing))}; "
                "use strategy 'update' to merge",
                existing_id=item.id,
            )
        )
    return "skip"


async def _merge_into(w: WishRun, line: int, record: fmt.WishRecord, item_id: uuid.UUID) -> Action:
    run = w.run
    item, existing = await _existing(w, item_id)
    newer = merge.is_newer(record.updated_at, item.updated_at)
    changes = merge.plan_merge(
        existing, _incoming(record), incoming_newer=newer, fields=merge.WISH_MERGE_FIELDS
    )
    drop_barcode_clash(run, w.wishes, record, item.id, changes)
    if not changes:
        return "skip"
    if not run.options.dry_run:
        values = await image_changes(run, line, dict(changes))
        async with run.session.begin_nested():
            newest = latest(item.updated_at, record.updated_at)
            await write_update(run.session, WishlistItem, item.id, values, newest)
    w.wishes.add(
        item.id,
        changes.get("barcode", existing["barcode"]),
        changes.get("title", existing["title"]),
        changes.get("authors", existing["authors"]),
    )
    await commit_if_due(run)
    return "update"


async def _import_one(w: WishRun, line: int, record: fmt.WishRecord) -> Action:
    owner = _owned_by(w, record)
    if owner is not None:
        message = (
            f"wish '{record.title}' not restored: barcode {record.barcode} is already owned "
            f"(book {owner})"
        )
        w.run.result.warnings.append(_issue(line, message))
        return "skip"
    found = w.wishes.find(record.id, record.barcode, record.title, record.authors)
    if found is None:
        return await _create(w, line, record)
    if w.run.options.strategy is Strategy.update:
        return await _merge_into(w, line, record, found)
    return await _skip(w, record, found)


async def _handle(w: WishRun, line: int, record: fmt.WishRecord) -> None:
    try:
        action = await _import_one(w, line, record)
    except (IntegrityError, DataError) as error:  # this wish only; its savepoint rolled back
        w.run.result.errors.append(_issue(line, database_message(error)))
        return
    counter = COUNTERS[action]
    setattr(w.counts, counter, getattr(w.counts, counter) + 1)


async def import_wishes(
    run: Run, records: Iterable[tuple[int, fmt.WishRecord | LineIssue]]
) -> None:
    """Apply the wishlist records after the books of the same archive (``run`` is their run)."""
    w = WishRun(run, await LibraryIndex.load(run.session, WishlistItem), WishlistImportCounts())
    run.result.wishlist = w.counts
    for line, item in records:
        if isinstance(item, LineIssue):
            run.result.errors.append(_issue(item.line, item.message))
        else:
            await _handle(w, line, item)
