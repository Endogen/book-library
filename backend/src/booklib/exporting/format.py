"""Specification of the ``.codex`` archive as code (prose version: docs/EXPORT_FORMAT.md)."""

import re
import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints

from booklib.models.enums import Availability, FileKind
from booklib.schemas.book import BookCreate
from booklib.schemas.types import CurrencyCode, Money, OutMoney

FORMAT_NAME = "codex-library"
FORMAT_VERSION = 1  # major version: only breaking changes bump it, additions never do
SUPPORTED_VERSIONS = frozenset({FORMAT_VERSION})

MANIFEST = "manifest.json"
BOOKS = "books.jsonl"
PROVIDER_SETTINGS = "provider_settings.json"
SETTINGS = "settings.json"
DASHBOARDS = "dashboards.json"
IMAGE_DIR = "images"
FILE_DIR = "files"
SETTINGS_ENTRIES = (PROVIDER_SETTINGS, SETTINGS, DASHBOARDS)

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


class Manifest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    format: Literal["codex-library"]
    version: int | str  # major number; "1.2" style strings are tolerated
    exported_at: AwareDatetime
    generator: str
    scope: Literal["all", "selection"] = "all"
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
    live_source: Annotated[str, StringConstraints(max_length=500)] | None = None
    live_url: Annotated[str, StringConstraints(max_length=2000)] | None = None
    live_checked_at: AwareDatetime | None = None
    created_at: AwareDatetime | None = None
    updated_at: AwareDatetime | None = None
    price_history: list[PricePointRecord] = []
    files: list[FileRecord] = []


def utc_iso(moment: datetime) -> str:
    return moment.isoformat().replace("+00:00", "Z")
