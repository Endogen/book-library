"""Specification of the ``.codex`` archive as code (prose version: docs/EXPORT_FORMAT.md)."""

import re
import uuid
from datetime import date
from typing import Annotated, Final, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from booklib.models.enums import Availability, FileKind, ReadingOutcome
from booklib.schemas.book import BookCreate
from booklib.schemas.types import CurrencyCode, Money, OptText, OutMoney
from booklib.schemas.wishlist import WishFields

FORMAT_NAME: Final = "codex-library"
FORMAT_VERSION = 1  # major version: only breaking changes bump it, additions never do
SUPPORTED_VERSIONS = frozenset({FORMAT_VERSION})
Scope = Literal["all", "selection"]  # the whole library, or chosen books

MANIFEST = "manifest.json"
BOOKS = "books.jsonl"
WISHLIST = "wishlist.jsonl"  # whole-collection exports only
PROVIDER_SETTINGS = "provider_settings.json"
SETTINGS = "settings.json"
DASHBOARDS = "dashboards.json"
IMAGE_DIR = "images"
FILE_DIR = "files"

IMAGE_EXTENSIONS = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
STORED_KINDS = frozenset({FileKind.pdf, FileKind.epub, FileKind.cbz})  # already compressed

_SHA256 = r"[0-9a-f]{64}"
_IMAGE_REF = re.compile(rf"^{IMAGE_DIR}/({_SHA256})$")

Sha256 = Annotated[str, StringConstraints(pattern=f"^{_SHA256}$")]
ImageRef = Annotated[str, StringConstraints(pattern=f"^{IMAGE_DIR}/{_SHA256}$")]
SourceText = Annotated[str, StringConstraints(min_length=1, max_length=500)]
LiveSource = Annotated[str, StringConstraints(max_length=500)]
LiveUrl = Annotated[str, StringConstraints(max_length=2000)]


def image_ref(sha256: str) -> str:
    return f"{IMAGE_DIR}/{sha256}"


def image_sha(ref: str) -> str | None:
    match = _IMAGE_REF.match(ref)
    return match.group(1) if match else None


def image_entry_name(sha256: str, mime: str) -> str:
    return f"{image_ref(sha256)}.{IMAGE_EXTENSIONS.get(mime, 'bin')}"


def file_entry_path(book_id: uuid.UUID, filename: str) -> str:
    return f"{FILE_DIR}/{book_id}/{filename}"


class EntryInfo(BaseModel):
    """Integrity data of one archive entry (the ZIP directory also carries a CRC-32)."""

    sha256: Sha256
    size: int = Field(ge=0)


class Counts(BaseModel):
    books: int = Field(ge=0)
    images: int = Field(ge=0)
    files: int = Field(ge=0)
    wishlist: int = Field(default=0, ge=0)  # added later: older archives lack it (no wishes)


class Manifest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    format: Literal["codex-library"]
    version: int | str  # major number; "1.2" style strings are tolerated
    exported_at: AwareDatetime
    generator: str
    scope: Scope = "all"
    counts: Counts
    include_files: bool = True
    include_images: bool = True
    entries: dict[str, EntryInfo] = {}


class PricePointRecord(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    price: Money | None = None
    currency: CurrencyCode = None
    availability: Availability = Availability.unknown
    source: SourceText
    checked_at: AwareDatetime


class FileRecord(BaseModel):
    """Reference from a book to one digital copy stored at ``path`` inside the archive."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    filename: Annotated[str, StringConstraints(min_length=1, max_length=255)]
    kind: FileKind
    mime: Annotated[str, StringConstraints(min_length=1, max_length=200)]
    size_bytes: int = Field(ge=0)
    sha256: Sha256
    path: Annotated[str, StringConstraints(min_length=1, max_length=600)]
    created_at: AwareDatetime | None = None


class ReadingRecord(BaseModel):
    """One read of the book (``readings[]``); the book's reading fields mirror the latest."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    started_on: date | None = None
    finished_on: date | None = None
    outcome: ReadingOutcome
    note: OptText = None
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime | None = None


class LoanRecord(BaseModel):
    """One loan of the book (``loans[]``); ``lent_to`` mirrors the open one."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    borrower: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
    lent_on: date | None = None
    due_on: date | None = None
    returned_on: date | None = None
    note: OptText = None
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime | None = None


class QuoteRecord(BaseModel):
    """A passage kept from the book (``quotes[]``)."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
    page: Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None = None
    note: OptText = None
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime | None = None


class BookRecord(BookCreate):
    """One line of ``books.jsonl``: the editable book fields plus identity, live block,
    timestamps, price history, digital copies and archive references for the images.
    Unknown fields are ignored so newer exports stay importable."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    cover_image_id: uuid.UUID | None = Field(default=None, exclude=True)  # use cover_image
    spine_image_id: uuid.UUID | None = Field(default=None, exclude=True)  # use spine_image
    cover_image: ImageRef | None = None
    spine_image: ImageRef | None = None
    live_price: OutMoney | None = None
    live_currency: CurrencyCode = None
    live_availability: Availability | None = None
    live_source: LiveSource | None = None
    live_url: LiveUrl | None = None
    live_checked_at: AwareDatetime | None = None
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime | None = None
    price_history: list[PricePointRecord] = []
    files: list[FileRecord] = []
    # None: an archive from before the reading log / loans; the log is then built from the
    # book's read_status / dates and lent_to (exporting/records_io.py).
    readings: list[ReadingRecord] | None = None
    loans: list[LoanRecord] | None = None
    quotes: list[QuoteRecord] = []


class WishRecord(WishFields):
    """One line of ``wishlist.jsonl``: the wish's editable fields (validated like the wishlist
    editor's) plus identity, latest live quote, timestamps and the archive reference of the
    cover. Unknown fields are ignored so newer exports stay importable."""

    model_config = ConfigDict(extra="ignore")

    id: uuid.UUID | None = None
    cover_image_id: uuid.UUID | None = Field(default=None, exclude=True)  # use cover_image
    cover_image: ImageRef | None = None
    live_price: OutMoney | None = None
    live_currency: CurrencyCode = None
    live_availability: Availability | None = None
    live_source: LiveSource | None = None
    live_url: LiveUrl | None = None
    live_checked_at: AwareDatetime | None = None
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime | None = None
