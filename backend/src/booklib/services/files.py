"""Digital copies of books: classify, store, slice-read."""

import hashlib
import io
import re
import uuid
import zipfile
from dataclasses import dataclass
from pathlib import PurePosixPath

from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.db import execute_dml
from booklib.errors import NotFoundError, ValidationFailed
from booklib.models import Book, BookFile
from booklib.models.enums import FileKind
from booklib.schemas.book import BookFileMeta

_EXTENSION_KIND = {
    ".epub": FileKind.epub,
    ".pdf": FileKind.pdf,
    ".txt": FileKind.txt,
    ".md": FileKind.md,
    ".markdown": FileKind.md,
    ".html": FileKind.html,
    ".htm": FileKind.html,
    ".cbz": FileKind.cbz,
}
_KIND_MIME = {
    FileKind.epub: "application/epub+zip",
    FileKind.pdf: "application/pdf",
    FileKind.txt: "text/plain; charset=utf-8",
    FileKind.md: "text/markdown; charset=utf-8",
    FileKind.html: "text/html; charset=utf-8",
    FileKind.cbz: "application/vnd.comicbook+zip",
    FileKind.other: "application/octet-stream",
}
_TEXT_KINDS = {FileKind.txt, FileKind.md}
_EPUB_MIMETYPE = b"application/epub+zip"
_META_COLUMNS = (
    BookFile.id,
    BookFile.book_id,
    BookFile.kind,
    BookFile.filename,
    BookFile.mime,
    BookFile.size_bytes,
    BookFile.sha256,
    BookFile.text_content.is_not(None).label("has_text"),
    BookFile.created_at,
)


@dataclass(frozen=True)
class Classified:
    kind: FileKind
    mime: str


def _invalid(filename: str, expected: str) -> ValidationFailed:
    return ValidationFailed(f"'{filename}' is not a valid {expected} file", code="invalid_file")


def safe_filename(raw: str | None) -> str:
    """The last path segment without control characters; ``file`` when nothing usable is left
    (empty, or only dots such as ``..``, which no archive or file system takes as a name)."""
    name = PurePosixPath((raw or "").replace("\\", "/")).name
    name = re.sub(r"[\x00-\x1f\x7f]", "", name).strip()[:255]
    return name if name.strip(".") else "file"


def _is_epub(data: bytes) -> bool:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as archive:
            return archive.read("mimetype").strip() == _EPUB_MIMETYPE
    except (zipfile.BadZipFile, KeyError):
        return False


def _is_zip(data: bytes) -> bool:
    return data[:4] in (b"PK\x03\x04", b"PK\x05\x06") and zipfile.is_zipfile(io.BytesIO(data))


def _looks_textual(data: bytes) -> bool:
    return b"\x00" not in data[:8192]


_CONTENT_CHECKS = {
    FileKind.epub: (_is_epub, "EPUB"),
    FileKind.pdf: (lambda data: data.startswith(b"%PDF-"), "PDF"),
    FileKind.cbz: (_is_zip, "CBZ"),
    FileKind.txt: (_looks_textual, "text"),
    FileKind.md: (_looks_textual, "text"),
    FileKind.html: (_looks_textual, "text"),
}


def _check_claimed_kind(filename: str, claimed: FileKind | None, data: bytes) -> FileKind:
    """The extension claims a kind; make sure the content really is that kind."""
    if claimed is None:
        return FileKind.other
    matches, label = _CONTENT_CHECKS[claimed]
    if not matches(data):
        raise _invalid(filename, label)
    return claimed


def classify(filename: str, data: bytes) -> Classified:
    """Infer ``kind``/mime from extension, verified against the content (magic bytes)."""
    claimed = _EXTENSION_KIND.get(PurePosixPath(filename).suffix.lower())
    if claimed is None and data.startswith(b"%PDF-"):
        claimed = FileKind.pdf
    elif claimed is None and _is_epub(data):
        claimed = FileKind.epub
    kind = _check_claimed_kind(filename, claimed, data)
    return Classified(kind, _KIND_MIME[kind])


def decode_text(data: bytes) -> str:
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            return data.decode(encoding).replace("\x00", "")
        except UnicodeDecodeError:
            continue
    return data.decode("latin-1").replace("\x00", "")


def _not_found() -> NotFoundError:
    return NotFoundError("File not found", code="file_not_found")


async def list_file_meta(session: AsyncSession, book_id: uuid.UUID) -> list[BookFileMeta]:
    rows = await session.execute(
        select(*_META_COLUMNS).where(BookFile.book_id == book_id).order_by(BookFile.created_at)
    )
    return [BookFileMeta.model_validate(row) for row in rows]


async def get_file_meta(session: AsyncSession, file_id: uuid.UUID) -> BookFileMeta:
    row = (await session.execute(select(*_META_COLUMNS).where(BookFile.id == file_id))).first()
    if row is None:
        raise _not_found()
    return BookFileMeta.model_validate(row)


async def add_file(
    session: AsyncSession, book_id: uuid.UUID, filename: str | None, data: bytes
) -> tuple[BookFileMeta, bool]:
    """Store a digital copy. Returns (meta, created); re-uploading identical bytes is a no-op."""
    if await session.scalar(select(Book.id).where(Book.id == book_id)) is None:
        raise NotFoundError("Book not found", code="book_not_found")
    name = safe_filename(filename)
    classified = classify(name, data)
    sha256 = hashlib.sha256(data).hexdigest()
    duplicate = await session.scalar(
        select(BookFile.id).where(BookFile.book_id == book_id, BookFile.sha256 == sha256)
    )
    if duplicate is not None:
        return await get_file_meta(session, duplicate), False
    stored = BookFile(
        book_id=book_id,
        kind=classified.kind,
        filename=name,
        mime=classified.mime,
        size_bytes=len(data),
        sha256=sha256,
        data=data,
        text_content=decode_text(data) if classified.kind in _TEXT_KINDS else None,
    )
    session.add(stored)
    await session.commit()
    return await get_file_meta(session, stored.id), True


async def delete_file(session: AsyncSession, file_id: uuid.UUID) -> None:
    deleted = await execute_dml(session, delete(BookFile).where(BookFile.id == file_id))
    await session.commit()
    if deleted == 0:
        raise _not_found()


async def read_slice(session: AsyncSession, file_id: uuid.UUID, start: int, length: int) -> bytes:
    """Read ``length`` bytes from offset ``start`` without loading the whole blob."""
    chunk = await session.scalar(
        select(func.substr(BookFile.data, start + 1, length)).where(BookFile.id == file_id)
    )
    if chunk is None:
        raise _not_found()
    return chunk


async def get_text(session: AsyncSession, file_id: uuid.UUID) -> str:
    text = await session.scalar(select(BookFile.text_content).where(BookFile.id == file_id))
    if text is None:
        raise NotFoundError("This file has no extracted text", code="no_text_content")
    return text
