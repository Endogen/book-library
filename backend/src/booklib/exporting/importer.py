"""Apply book records to the library: create, merge or skip. Idempotent and crash-safe.

* every book (row, price history, digital copies) is written inside its own savepoint, so one bad
  record never spoils another, and the surrounding transaction is committed per batch: a crash
  loses at most the current batch and the run can simply be repeated;
* images are stored (deduplicated by sha256) before the book transaction, which is harmless
  when the run is repeated;
* a dry run goes through exactly the same decisions but writes nothing.
"""

import asyncio
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal, Protocol

from sqlalchemy import select, update
from sqlalchemy.exc import DataError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ValidationFailed
from booklib.exporting import format as fmt
from booklib.exporting import merge, records_io
from booklib.exporting.matching import LibraryIndex
from booklib.exporting.reader import AssetUnavailable
from booklib.exporting.records import (
    IMAGE_REFS,
    insert_values,
    latest,
    record_attributes,
    row_attributes,
)
from booklib.models import Book, BookFile, Image, PriceHistory
from booklib.schemas.transfer import (
    ImportConflict,
    ImportResult,
    ItemPreview,
    LineIssue,
    Strategy,
)
from booklib.services import files as file_service
from booklib.services import images as image_service

COMMIT_WEIGHT = 50  # a batch is committed after this many books (large files count extra)
PREVIEW_LIMIT = 500
_MIB = 1024 * 1024

Action = Literal["import", "update", "skip"]
PointKey = tuple[datetime, str, Decimal | None, str | None, str]


@dataclass(frozen=True)
class ImportOptions:
    strategy: Strategy = Strategy.skip
    dry_run: bool = False
    include_settings: bool = False


class AssetSource(Protocol):
    def read_image(self, ref: str) -> bytes: ...

    def read_file(self, path: str, sha256: str) -> bytes: ...


class NoAssets:
    """Sources without attachments (CSV)."""

    def read_image(self, ref: str) -> bytes:
        raise AssetUnavailable("this source carries no images")

    def read_file(self, path: str, sha256: str) -> bytes:
        raise AssetUnavailable("this source carries no files")


@dataclass
class Run:
    session: AsyncSession
    options: ImportOptions
    assets: AssetSource
    index: LibraryIndex
    result: ImportResult
    images: dict[str, uuid.UUID] = field(default_factory=dict)
    weight: int = 0


@dataclass
class Children:
    """Price points and digital copies that still have to be added to a book."""

    points: list[fmt.PricePointRecord] = field(default_factory=list)
    files: list[fmt.FileRecord] = field(default_factory=list)
    records: records_io.RecordChildren = field(default_factory=records_io.RecordChildren)

    def __bool__(self) -> bool:
        return bool(self.points or self.files or self.records)


# --- small helpers ---------------------------------------------------------------------------


def _kind(record: fmt.BookRecord | fmt.WishRecord) -> str:
    return "wishlist item" if isinstance(record, fmt.WishRecord) else "book"


def warn(run: Run, line: int, message: str) -> None:
    run.result.warnings.append(LineIssue(line=line, message=message))


def _note(run: Run, line: int, record: fmt.BookRecord, action: Action) -> None:
    preview = run.result.items_preview
    if preview is not None and len(preview) < PREVIEW_LIMIT:
        preview.append(
            ItemPreview(
                line=line,
                title=record.title,
                authors=record.authors,
                barcode=record.barcode,
                action=action,
            )
        )


async def commit_if_due(run: Run, extra_bytes: int = 0) -> None:
    if run.options.dry_run:
        return
    run.weight += 1 + extra_bytes // _MIB
    if run.weight >= COMMIT_WEIGHT:
        await run.session.commit()
        run.weight = 0


# --- images ---------------------------------------------------------------------------------


async def _image_id(run: Run, line: int, ref: str | None, what: str) -> uuid.UUID | None:
    if ref is None:
        return None
    if ref in run.images:
        return run.images[ref]
    try:
        data = await asyncio.to_thread(run.assets.read_image, ref)
        meta = await image_service.store_image(run.session, data)
    except AssetUnavailable as error:
        warn(run, line, f"{what} {ref} not imported: {error}")
        return None
    except ValidationFailed as error:
        warn(run, line, f"{what} {ref} not imported: {error.message}")
        return None
    run.images[ref] = meta.id
    return meta.id


async def image_columns(run: Run, line: int, refs: dict[str, str | None]) -> dict[str, Any]:
    """``{"cover_image": ref}`` -> ``{"cover_image_id": id}`` for the images that are stored."""
    columns = {}
    for field_name, ref in refs.items():
        image_id = await _image_id(run, line, ref, field_name.replace("_", " "))
        if image_id is not None:
            columns[f"{field_name}_id"] = image_id
    return columns


async def image_refs_of(
    session: AsyncSession, row: Any, names: tuple[str, ...] = IMAGE_REFS
) -> dict[str, str | None]:
    """``{"cover_image": "images/<sha>"}`` of a stored row (a book, or a wish's cover)."""
    refs: dict[str, str | None] = {}
    for name in names:
        image_id = getattr(row, f"{name}_id")
        sha = await session.scalar(select(Image.sha256).where(Image.id == image_id))
        refs[name] = fmt.image_ref(sha) if sha else None
    return refs


# --- price history and digital copies ---------------------------------------------------------


def _point_key(point: fmt.PricePointRecord | PriceHistory) -> PointKey:
    return (point.checked_at, point.source, point.price, point.currency, str(point.availability))


async def _known_points(session: AsyncSession, book_id: uuid.UUID) -> set[PointKey]:
    rows = await session.scalars(select(PriceHistory).where(PriceHistory.book_id == book_id))
    return {_point_key(row) for row in rows}


async def _known_hashes(session: AsyncSession, book_id: uuid.UUID) -> set[str]:
    rows = await session.scalars(select(BookFile.sha256).where(BookFile.book_id == book_id))
    return set(rows)


async def _taken_ids(session: AsyncSession, column: Any, wanted: list[uuid.UUID | None]) -> set:
    ids = [item for item in wanted if item is not None]
    if not ids:
        return set()
    return set(await session.scalars(select(column).where(column.in_(ids))))


def _new_points(
    points: list[fmt.PricePointRecord], known: set[PointKey]
) -> list[fmt.PricePointRecord]:
    fresh = []
    for point in points:
        key = _point_key(point)
        if key not in known:
            known.add(key)
            fresh.append(point)
    return fresh


def _new_files(refs: list[fmt.FileRecord], known: set[str]) -> list[fmt.FileRecord]:
    fresh = []
    for ref in refs:
        if ref.sha256 not in known:
            known.add(ref.sha256)
            fresh.append(ref)
    return fresh


async def _children_to_add(
    session: AsyncSession, book_id: uuid.UUID, record: fmt.BookRecord
) -> Children:
    """What of the record's price history / files the (existing) book does not have yet."""
    points = _new_points(record.price_history, await _known_points(session, book_id))
    files = _new_files(record.files, await _known_hashes(session, book_id))
    return Children(points, files, await records_io.to_add(session, book_id, record))


def _point_row(book_id: uuid.UUID, point: fmt.PricePointRecord, taken: set) -> PriceHistory:
    keep_id = point.id is not None and point.id not in taken
    return PriceHistory(
        id=point.id if keep_id else uuid.uuid4(),
        book_id=book_id,
        price=point.price,
        currency=point.currency,
        availability=point.availability,
        source=point.source,
        checked_at=point.checked_at,
    )


def _file_row(book_id: uuid.UUID, ref: fmt.FileRecord, data: bytes, taken: set) -> BookFile:
    name = file_service.safe_filename(ref.filename)
    classified = file_service.classify(name, data)
    keep_id = ref.id is not None and ref.id not in taken
    is_text = classified.kind in file_service._TEXT_KINDS
    row = BookFile(
        id=ref.id if keep_id else uuid.uuid4(),
        book_id=book_id,
        kind=classified.kind,
        filename=name,
        mime=classified.mime,
        size_bytes=len(data),
        sha256=ref.sha256,
        data=data,
        text_content=file_service.decode_text(data) if is_text else None,
    )
    if ref.created_at is not None:
        row.created_at = ref.created_at
    return row


async def _load_file(run: Run, line: int, ref: fmt.FileRecord) -> bytes | None:
    try:
        return await asyncio.to_thread(run.assets.read_file, ref.path, ref.sha256)
    except AssetUnavailable as error:
        warn(run, line, f"file {ref.filename!r} not imported: {error}")
        return None


async def _store_file(
    run: Run, line: int, book_id: uuid.UUID, ref: fmt.FileRecord, taken: set[uuid.UUID]
) -> int:
    """Insert one digital copy right away so only one file's bytes are in memory at a time."""
    data = await _load_file(run, line, ref)
    if data is None:
        return 0
    try:
        row = _file_row(book_id, ref, data, taken)
    except ValidationFailed as error:
        warn(run, line, f"file {ref.filename!r} not imported: {error.message}")
        return 0
    run.session.add(row)
    await run.session.flush()
    run.session.expunge(row)
    return len(data)


async def _add_children(run: Run, line: int, book_id: uuid.UUID, children: Children) -> int:
    """Add points and files to the book; returns the bytes of file content added."""
    taken_points = await _taken_ids(run.session, PriceHistory.id, [p.id for p in children.points])
    run.session.add_all(_point_row(book_id, p, taken_points) for p in children.points)
    taken_files = await _taken_ids(run.session, BookFile.id, [f.id for f in children.files])
    sizes = [await _store_file(run, line, book_id, ref, taken_files) for ref in children.files]
    for warning in await records_io.insert(run.session, book_id, children.records):
        warn(run, line, warning)
    return sum(sizes)


# --- create ---------------------------------------------------------------------------------


def id_collision(
    index: LibraryIndex, record: fmt.BookRecord | fmt.WishRecord
) -> ImportConflict | None:
    if record.id is None or not index.is_id_collision(record.id, record.barcode):
        return None
    return ImportConflict(
        title=record.title,
        reason=f"id belongs to a different {_kind(record)} (other barcode); imported with a new id",
        existing_id=record.id,
    )


async def _insert_book(run: Run, line: int, book_id: uuid.UUID, record: fmt.BookRecord) -> int:
    columns = await image_columns(
        run, line, {"cover_image": record.cover_image, "spine_image": record.spine_image}
    )
    async with run.session.begin_nested():
        run.session.add(Book(id=book_id, **insert_values(record), **columns))
        await run.session.flush()
        records = await records_io.to_add(run.session, None, record)
        size = await _add_children(
            run, line, book_id, Children(_unique_points(record), record.files, records)
        )
        await records_io.settle(run.session, book_id, record)
    return size


def _unique_points(record: fmt.BookRecord) -> list[fmt.PricePointRecord]:
    return _new_points(record.price_history, set())


async def _create(run: Run, line: int, record: fmt.BookRecord) -> Action:
    if (conflict := id_collision(run.index, record)) is not None:
        run.result.conflicts.append(conflict)
    book_id = run.index.fresh_id(record.id)
    size = 0
    if not run.options.dry_run:
        size = await _insert_book(run, line, book_id, record)
    run.index.add(book_id, record.barcode, record.title, record.authors)
    run.result.imported += 1
    await commit_if_due(run, size)
    return "import"


# --- existing books ---------------------------------------------------------------------------


async def _load_existing(session: AsyncSession, book_id: uuid.UUID) -> tuple[Book, dict[str, Any]]:
    book = await session.get(Book, book_id, populate_existing=True)
    assert book is not None, "the index only knows books that exist"
    return book, row_attributes(book) | await image_refs_of(session, book)


async def _skip(run: Run, record: fmt.BookRecord, book_id: uuid.UUID) -> Action:
    _, existing = await _load_existing(run.session, book_id)
    differing = merge.plan_merge(existing, record_attributes(record), incoming_newer=True)
    if differing:
        fields = ", ".join(sorted(differing))
        run.result.conflicts.append(
            ImportConflict(
                title=record.title,
                reason=f"already in the library with different {fields}; "
                "use strategy 'update' to merge",
                existing_id=book_id,
            )
        )
    run.result.skipped += 1
    return "skip"


def drop_barcode_clash(
    run: Run,
    index: LibraryIndex,
    record: fmt.BookRecord | fmt.WishRecord,
    row_id: uuid.UUID,
    changes: dict[str, Any],
) -> None:
    """A barcode is unique: an update never takes one another row of ``index`` already has."""
    owner = index.barcodes.get(changes.get("barcode") or "")
    if owner is None or owner == row_id:
        return
    changes.pop("barcode", None)
    changes.pop("isbn10", None)
    run.result.conflicts.append(
        ImportConflict(
            title=record.title,
            reason=f"barcode {record.barcode} belongs to another {_kind(record)}; "
            "kept the existing one",
            existing_id=owner,
        )
    )


async def image_changes(run: Run, line: int, changes: dict[str, Any]) -> dict[str, Any]:
    """``changes`` with image references replaced by the stored images' id columns. Images are
    stored before the row's savepoint, so a rolled-back row never strands a cached image id."""
    refs = {name: changes.pop(name) for name in merge.IMAGE_FIELDS if name in changes}
    return {**changes, **await image_columns(run, line, refs)}


async def write_update(
    session: AsyncSession, model: Any, row_id: uuid.UUID, values: dict[str, Any], newest: datetime
) -> None:
    if values:
        values["updated_at"] = newest  # explicit, so the column's onupdate does not bump it
        await session.execute(update(model).where(model.id == row_id).values(**values))


async def _apply_update(
    run: Run,
    line: int,
    book: Book,
    update_: tuple[dict[str, Any], Children, datetime],
    record: fmt.BookRecord,
) -> int:
    changes, children, newest = update_
    values = await image_changes(run, line, changes)
    async with run.session.begin_nested():
        await write_update(run.session, Book, book.id, values, newest)
        size = await _add_children(run, line, book.id, children)
        await records_io.settle(run.session, book.id, record)
    return size


async def _merge_into(run: Run, line: int, record: fmt.BookRecord, book_id: uuid.UUID) -> Action:
    book, existing = await _load_existing(run.session, book_id)
    newer = merge.is_newer(record.updated_at, book.updated_at)
    changes = merge.plan_merge(existing, record_attributes(record), incoming_newer=newer)
    drop_barcode_clash(run, run.index, record, book_id, changes)
    children = await _children_to_add(run.session, book_id, record)
    if not changes and not children:
        run.result.skipped += 1
        return "skip"
    size = 0
    if not run.options.dry_run:
        newest = latest(book.updated_at, record.updated_at)
        size = await _apply_update(run, line, book, (dict(changes), children, newest), record)
    run.index.add(
        book_id,
        changes.get("barcode", book.barcode),
        changes.get("title", existing["title"]),
        changes.get("authors", existing["authors"]),
    )
    run.result.updated += 1
    await commit_if_due(run, size)
    return "update"


# --- driver -----------------------------------------------------------------------------------


async def _import_one(run: Run, line: int, record: fmt.BookRecord) -> Action:
    found = run.index.find(record.id, record.barcode, record.title, record.authors)
    if found is None:
        return await _create(run, line, record)
    if run.options.strategy is Strategy.update:
        return await _merge_into(run, line, record, found)
    return await _skip(run, record, found)


async def _handle(run: Run, line: int, record: fmt.BookRecord) -> None:
    try:
        action = await _import_one(run, line, record)
    except (IntegrityError, DataError) as error:  # this record only; its savepoint rolled back
        run.result.errors.append(LineIssue(line=line, message=database_message(error)))
        return
    _note(run, line, record, action)


def database_message(error: IntegrityError | DataError) -> str:
    detail = str(error.orig).splitlines()[0] if error.orig else "database rejected the record"
    return f"record could not be stored: {detail}"


async def begin(session: AsyncSession, assets: AssetSource, options: ImportOptions) -> Run:
    result = ImportResult(dry_run=options.dry_run, items_preview=[] if options.dry_run else None)
    return Run(session, options, assets, await LibraryIndex.load(session), result)


async def apply_records(run: Run, records: Any) -> None:
    """``records`` yields ``(line, BookRecord | LineIssue)``; bad lines are reported, not fatal."""
    for line, item in records:
        if isinstance(item, LineIssue):
            run.result.errors.append(item)
        else:
            await _handle(run, line, item)


async def finish(run: Run) -> ImportResult:
    if not run.options.dry_run:
        await run.session.commit()
    return run.result


async def import_records(
    session: AsyncSession,
    records: Any,
    assets: AssetSource,
    options: ImportOptions,
) -> ImportResult:
    """Books only (CSV sources); ``services.transfer`` runs the same steps plus the wishlist."""
    run = await begin(session, assets, options)
    await apply_records(run, records)
    return await finish(run)
