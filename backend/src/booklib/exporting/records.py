"""Mapping between archive records (``BookRecord``, ``WishRecord``) and ORM rows, both
directions."""

from collections.abc import Sequence
from datetime import datetime
from typing import Any

from pydantic import BaseModel

from booklib.exporting.format import BookRecord, WishRecord
from booklib.models import Book, WishlistItem
from booklib.schemas.book import Dimensions

IMAGE_ID_FIELDS = {"cover_image_id", "spine_image_id"}
IMAGE_REFS = ("cover_image", "spine_image")
WISH_IMAGE_REFS = ("cover_image",)
TIMESTAMPS = ("created_at", "updated_at")
RECORD_COLUMNS = tuple(
    name for name in BookRecord.model_fields if hasattr(Book, name) and name not in IMAGE_ID_FIELDS
)
WISH_COLUMNS = tuple(
    name
    for name in WishRecord.model_fields
    if hasattr(WishlistItem, name) and name not in IMAGE_ID_FIELDS
)


def plain(value: Any) -> Any:
    """Comparable plain value (nested models become dicts without their null members)."""
    if isinstance(value, Dimensions):
        return value.model_dump(exclude_none=True)
    return value


def row_attributes(
    row: Book | WishlistItem, columns: Sequence[str] = RECORD_COLUMNS
) -> dict[str, Any]:
    """Every record column of an ORM row (a book, or a wish with ``WISH_COLUMNS``), as plain
    values."""
    return {name: plain(getattr(row, name)) for name in columns}


def record_attributes(
    record: BaseModel, columns: Sequence[str] = RECORD_COLUMNS, refs: Sequence[str] = IMAGE_REFS
) -> dict[str, Any]:
    return {name: plain(getattr(record, name)) for name in (*columns, *refs)}


def insert_values(record: BaseModel, columns: Sequence[str] = RECORD_COLUMNS) -> dict[str, Any]:
    """Column values for a new row (timestamps only when the archive carries them)."""
    values = {name: plain(getattr(record, name)) for name in columns if name != "id"}
    return {k: v for k, v in values.items() if not (k in TIMESTAMPS and v is None)}


def latest(first: datetime, second: datetime | None) -> datetime:
    return first if second is None or first >= second else second
