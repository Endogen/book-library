"""Build a ``.codex`` archive from the database, streaming into a spooled temp file."""

import asyncio
import contextlib
import json
import tempfile
import uuid
from collections.abc import AsyncIterator
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import PurePosixPath
from typing import IO, Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from booklib import __version__
from booklib.errors import AppError, NotFoundError
from booklib.exporting import format as fmt
from booklib.exporting import records_io, settings_io
from booklib.exporting.records import RECORD_COLUMNS, WISH_COLUMNS
from booklib.exporting.writer import ArchiveWriter
from booklib.models import Book, BookFile, Image, PriceHistory, WishlistItem
from booklib.providers.registry import ProviderRegistry
from booklib.services import files as file_service

BATCH_SIZE = 100
CHUNK_BYTES = 1024 * 1024
SPOOL_BYTES = 8 * 1024 * 1024  # larger archives spill to a temporary file on disk
GENERATOR = f"codex-backend/{__version__}"
_FILE_COLUMNS = (
    BookFile.id,
    BookFile.book_id,
    BookFile.kind,
    BookFile.filename,
    BookFile.mime,
    BookFile.size_bytes,
    BookFile.sha256,
    BookFile.created_at,
)


class ExportIntegrityError(AppError):
    status_code = 500
    code = "export_integrity_error"


@dataclass(frozen=True)
class ExportOptions:
    ids: tuple[uuid.UUID, ...] | None = None
    include_files: bool = True
    include_images: bool = True

    @property
    def scope(self) -> fmt.Scope:
        return "all" if self.ids is None else "selection"


@dataclass(frozen=True)
class FileJob:
    file_id: uuid.UUID
    path: str
    size: int
    sha256: str
    compress: bool


@dataclass
class BookPlan:
    """What the books pass found out that the binary passes must still write."""

    count: int = 0
    wishes: int = 0
    images: dict[str, str] = field(default_factory=dict)  # sha256 -> mime
    files: list[FileJob] = field(default_factory=list)


@dataclass(frozen=True)
class ImageSide:
    sha256: str | None
    mime: str | None


# --- reading books ----------------------------------------------------------------------------


async def _ensure_selection_exists(session: AsyncSession, ids: tuple[uuid.UUID, ...]) -> None:
    found = set(await session.scalars(select(Book.id).where(Book.id.in_(ids))))
    missing = [str(book_id) for book_id in ids if book_id not in found]
    if missing:
        raise NotFoundError(
            f"{len(missing)} selected book(s) do not exist",
            code="book_not_found",
            details={"missing_ids": missing},
        )


async def _book_batches(
    session: AsyncSession, ids: tuple[uuid.UUID, ...] | None
) -> AsyncIterator[list[tuple[Book, ImageSide, ImageSide]]]:
    cover, spine = aliased(Image), aliased(Image)
    statement = (
        select(Book, cover.sha256, cover.mime, spine.sha256, spine.mime)
        .outerjoin(cover, Book.cover_image_id == cover.id)
        .outerjoin(spine, Book.spine_image_id == spine.id)
        .order_by(Book.created_at, Book.id)
    )
    if ids is not None:
        statement = statement.where(Book.id.in_(ids))
    offset = 0
    while True:
        rows = (await session.execute(statement.limit(BATCH_SIZE).offset(offset))).all()
        if not rows:
            return
        yield [(row[0], ImageSide(row[1], row[2]), ImageSide(row[3], row[4])) for row in rows]
        offset += BATCH_SIZE


async def _price_points(
    session: AsyncSession, book_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[fmt.PricePointRecord]]:
    rows = await session.scalars(
        select(PriceHistory)
        .where(PriceHistory.book_id.in_(book_ids))
        .order_by(PriceHistory.checked_at, PriceHistory.id)
    )
    grouped: dict[uuid.UUID, list[fmt.PricePointRecord]] = {}
    for row in rows:
        point = fmt.PricePointRecord.model_validate(row, from_attributes=True)
        grouped.setdefault(row.book_id, []).append(point)
    return grouped


async def _file_rows(
    session: AsyncSession, book_ids: list[uuid.UUID]
) -> dict[uuid.UUID, list[Any]]:
    rows = await session.execute(
        select(*_FILE_COLUMNS)
        .where(BookFile.book_id.in_(book_ids))
        .order_by(BookFile.book_id, BookFile.filename, BookFile.sha256, BookFile.id)
    )
    grouped: dict[uuid.UUID, list[Any]] = {}
    for row in rows:
        grouped.setdefault(row.book_id, []).append(row)
    return grouped


def _unique_path(book_id: uuid.UUID, filename: str, sha256: str, taken: set[str]) -> str:
    """Built from the sanitised name, so a stored name the reader would refuse (``..``, a
    slash...) cannot make the whole archive unreadable."""
    filename = file_service.safe_filename(filename)
    path = fmt.file_entry_path(book_id, filename)
    if path in taken:  # same name, different content: disambiguate by hash
        name = PurePosixPath(filename)
        path = fmt.file_entry_path(book_id, f"{name.stem}-{sha256[:8]}{name.suffix}")
    taken.add(path)
    return path


def _file_record(row: Any, path: str) -> fmt.FileRecord:
    return fmt.FileRecord(
        id=row.id,
        filename=row.filename,
        kind=row.kind,
        mime=row.mime,
        size_bytes=row.size_bytes,
        sha256=row.sha256,
        path=path,
        created_at=row.created_at,
    )


def _file_records(rows: list[Any], plan: BookPlan) -> list[fmt.FileRecord]:
    taken: set[str] = set()
    records = []
    for row in rows:
        path = _unique_path(row.book_id, row.filename, row.sha256, taken)
        compress = row.kind not in fmt.STORED_KINDS
        plan.files.append(FileJob(row.id, path, row.size_bytes, row.sha256, compress))
        records.append(_file_record(row, path))
    return records


def _image_ref(side: ImageSide, plan: BookPlan, options: ExportOptions) -> str | None:
    if side.sha256 is None or side.mime is None or not options.include_images:
        return None
    plan.images[side.sha256] = side.mime
    return fmt.image_ref(side.sha256)


def _book_record(
    book: Book,
    sides: tuple[ImageSide, ImageSide],
    related: tuple[list[fmt.PricePointRecord], list[fmt.FileRecord], dict[str, list[Any]]],
    plan: BookPlan,
    options: ExportOptions,
) -> fmt.BookRecord:
    values: dict[str, Any] = {name: getattr(book, name) for name in RECORD_COLUMNS}
    values["cover_image"] = _image_ref(sides[0], plan, options)
    values["spine_image"] = _image_ref(sides[1], plan, options)
    values["price_history"], values["files"], records = related
    return fmt.BookRecord.model_validate(values | records)


async def _records_of_batch(
    session: AsyncSession,
    batch: list[tuple[Book, ImageSide, ImageSide]],
    plan: BookPlan,
    options: ExportOptions,
) -> list[fmt.BookRecord]:
    ids = [book.id for book, _, _ in batch]
    points = await _price_points(session, ids)
    file_rows = await _file_rows(session, ids) if options.include_files else {}
    records = await records_io.for_export(session, ids)
    return [
        _book_record(
            book,
            (cover, spine),
            (
                points.get(book.id, []),
                _file_records(file_rows.get(book.id, []), plan),
                records[book.id],
            ),
            plan,
            options,
        )
        for book, cover, spine in batch
    ]


async def _write_books(
    session: AsyncSession, writer: ArchiveWriter, options: ExportOptions
) -> BookPlan:
    plan = BookPlan()
    with writer.stream(fmt.BOOKS, compress=True) as out:
        async for batch in _book_batches(session, options.ids):
            for record in await _records_of_batch(session, batch, plan, options):
                out.write(record.model_dump_json().encode() + b"\n")
                plan.count += 1
    return plan


async def _write_wishlist(
    session: AsyncSession, writer: ArchiveWriter, plan: BookPlan, options: ExportOptions
) -> None:
    """Every wish (whole-collection exports only); covers join the books' images."""
    statement = (
        select(WishlistItem, Image.sha256, Image.mime)
        .outerjoin(Image, WishlistItem.cover_image_id == Image.id)
        .order_by(WishlistItem.created_at, WishlistItem.id)
    )
    with writer.stream(fmt.WISHLIST, compress=True) as out:
        for item, sha256, mime in await session.execute(statement):
            values: dict[str, Any] = {name: getattr(item, name) for name in WISH_COLUMNS}
            values["cover_image"] = _image_ref(ImageSide(sha256, mime), plan, options)
            record = fmt.WishRecord.model_validate(values)
            out.write(record.model_dump_json().encode() + b"\n")
            plan.wishes += 1


# --- binary parts and metadata -------------------------------------------------------------------


async def _file_chunks(session: AsyncSession, job: FileJob) -> AsyncIterator[bytes]:
    position = 0
    while position < job.size:
        chunk = await file_service.read_slice(session, job.file_id, position, CHUNK_BYTES)
        if not chunk:
            break
        yield chunk
        position += len(chunk)


async def _write_file(session: AsyncSession, writer: ArchiveWriter, job: FileJob) -> None:
    with writer.stream(job.path, compress=job.compress, size_hint=job.size) as out:
        async for chunk in _file_chunks(session, job):
            await asyncio.to_thread(out.write, chunk)
    if writer.entries[job.path].sha256 != job.sha256:
        raise ExportIntegrityError(f"Stored digital copy {job.file_id} does not match its hash")


async def _write_images(
    session: AsyncSession, writer: ArchiveWriter, images: dict[str, str]
) -> None:
    for sha256 in sorted(images):
        data = await session.scalar(select(Image.data).where(Image.sha256 == sha256))
        writer.add_bytes(fmt.image_entry_name(sha256, images[sha256]), data or b"", compress=False)


def _json_bytes(document: Any) -> bytes:
    return json.dumps(document, ensure_ascii=False, indent=2, sort_keys=True).encode() + b"\n"


async def _write_settings(
    session: AsyncSession, writer: ArchiveWriter, registry: ProviderRegistry
) -> None:
    for name, document in (await settings_io.collect(session, registry)).items():
        writer.add_bytes(name, _json_bytes(document))


def _manifest(writer: ArchiveWriter, plan: BookPlan, options: ExportOptions) -> bytes:
    manifest = fmt.Manifest(
        format=fmt.FORMAT_NAME,
        version=fmt.FORMAT_VERSION,
        exported_at=datetime.now(UTC).replace(microsecond=0),
        generator=GENERATOR,
        scope=options.scope,
        counts=fmt.Counts(
            books=plan.count,
            images=len(plan.images),
            files=len(plan.files),
            wishlist=plan.wishes,
        ),
        include_files=options.include_files,
        include_images=options.include_images,
        entries=writer.entries,
    )
    return manifest.model_dump_json(indent=2).encode() + b"\n"


async def _begin_consistent_read(session: AsyncSession) -> None:
    """One snapshot for the whole export, even while the library is being edited."""
    await session.rollback()
    await session.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))


async def _write_all(
    session: AsyncSession, writer: ArchiveWriter, options: ExportOptions, registry: ProviderRegistry
) -> None:
    await _begin_consistent_read(session)
    if options.ids is not None:
        await _ensure_selection_exists(session, options.ids)
    plan = await _write_books(session, writer, options)
    if options.ids is None:
        await _write_wishlist(session, writer, plan, options)
    for job in plan.files:
        await _write_file(session, writer, job)
    await _write_images(session, writer, plan.images)
    if options.ids is None:
        await _write_settings(session, writer, registry)
    writer.add_bytes(fmt.MANIFEST, _manifest(writer, plan, options))


async def build_archive(
    session: AsyncSession, options: ExportOptions, registry: ProviderRegistry
) -> IO[bytes]:
    """Return a rewound temp file holding the finished archive. The caller closes it."""
    target = tempfile.SpooledTemporaryFile(max_size=SPOOL_BYTES)  # noqa: SIM115 - handed to caller
    writer = ArchiveWriter(target)
    try:
        await _write_all(session, writer, options, registry)
        writer.close()
    except BaseException:
        with contextlib.suppress(Exception):
            writer.close()  # keeps ZipFile.__del__ quiet
        target.close()
        raise
    target.seek(0)
    return target


def download_name(now: datetime | None = None) -> str:
    return f"codex-export-{(now or datetime.now(UTC)).date().isoformat()}.codex"
