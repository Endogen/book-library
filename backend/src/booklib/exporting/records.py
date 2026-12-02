"""Mapping between ``BookRecord`` (archive line) and the ``Book`` ORM row, both directions."""

from datetime import datetime
from typing import Any

from booklib.exporting.format import BookRecord
from booklib.models import Book
from booklib.schemas.book import Dimensions

IMAGE_ID_FIELDS = {"cover_image_id", "spine_image_id"}
IMAGE_REFS = ("cover_image", "spine_image")
TIMESTAMPS = ("created_at", "updated_at")
RECORD_COLUMNS = tuple(
    name for name in BookRecord.model_fields if hasattr(Book, name) and name not in IMAGE_ID_FIELDS
)


def plain(value: Any) -> Any:
    """Comparable plain value (nested models become dicts without their null members)."""
    if isinstance(value, Dimensions):
        return value.model_dump(exclude_none=True)
    return value


def book_attributes(book: Book) -> dict[str, Any]:
    """Every record column of an ORM book, as plain values."""
    return {name: plain(getattr(book, name)) for name in RECORD_COLUMNS}


def record_attributes(record: BookRecord) -> dict[str, Any]:
    return {name: plain(getattr(record, name)) for name in (*RECORD_COLUMNS, *IMAGE_REFS)}


def insert_values(record: BookRecord) -> dict[str, Any]:
    """Column values for a new ``Book`` (timestamps only when the archive carries them)."""
    values = {name: plain(getattr(record, name)) for name in RECORD_COLUMNS if name != "id"}
    return {k: v for k, v in values.items() if not (k in TIMESTAMPS and v is None)}


def latest(first: datetime, second: datetime | None) -> datetime:
    return first if second is None or first >= second else second
