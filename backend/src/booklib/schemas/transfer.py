"""Request / response models of the import and export endpoints (ARCHITECTURE.md section 5)."""

import uuid
from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Strategy(StrEnum):
    skip = "skip"  # books that already exist are left untouched
    update = "update"  # books that already exist receive the non-empty fields of the import


CsvFlavour = Literal["auto", "goodreads", "generic"]


class ExportRequest(BaseModel):
    """``ids`` omitted = whole collection (which also carries the settings)."""

    model_config = ConfigDict(extra="forbid")

    ids: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=10000)
    include_files: bool = True
    include_images: bool = True


class ImportConflict(BaseModel):
    title: str
    reason: str
    existing_id: uuid.UUID | None = None


class LineIssue(BaseModel):
    """Problem with one record; ``line`` is the 1-based line of the source file."""

    line: int
    message: str


class ItemPreview(BaseModel):
    line: int
    title: str
    authors: list[str]
    barcode: str | None
    action: Literal["import", "update", "skip"]


class WishlistImportCounts(BaseModel):
    """What happened to the archive's wishlist (``wishlist.jsonl``)."""

    imported: int = 0
    updated: int = 0
    skipped: int = 0  # unchanged, differing under strategy 'skip', or already owned (a warning)


class ImportResult(BaseModel):
    imported: int = 0
    skipped: int = 0
    updated: int = 0
    conflicts: list[ImportConflict] = []
    errors: list[LineIssue] = []  # records that were rejected and skipped
    warnings: list[LineIssue] = []  # records that were imported with a caveat
    dry_run: bool = False
    items_preview: list[ItemPreview] | None = None  # dry runs only (first 500 records)
    settings_imported: dict[str, int] | None = None
    wishlist: WishlistImportCounts | None = Field(
        default=None,
        description="Set when the archive carries a wishlist (whole-collection exports). "
        "Rejected or caveated wishes are in `errors` / `warnings` (messages start with "
        "'wishlist.jsonl: ', lines count in that file), differing ones in `conflicts`",
    )
