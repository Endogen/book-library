"""Create a book from a provider candidate (cover downloaded through the SSRF-safe fetcher)."""

import logging
import uuid
from typing import Any

from pydantic import ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import AppError, ConflictError, ValidationFailed
from booklib.models import Book
from booklib.schemas.book import BookCreate, BookUpdate
from booklib.schemas.candidate import BookCandidate
from booklib.services import books, images
from booklib.services.remote_fetch import RemoteFetcher

logger = logging.getLogger("booklib.lookup")

CANDIDATE_FIELDS = (
    "title",
    "subtitle",
    "authors",
    "barcode",
    "isbn10",
    "publisher",
    "published_date",
    "language",
    "page_count",
    "summary",
    "categories",
    "binding",
    "dimensions",
)


def candidate_values(candidate: BookCandidate) -> dict[str, Any]:
    values = candidate.model_dump(include=set(CANDIDATE_FIELDS), mode="json")
    values["metadata_source"] = candidate.provider
    return {key: value for key, value in values.items() if value not in (None, "", [])}


def book_data(values: dict[str, Any], what: str) -> BookCreate:
    """Validate merged field values as a new book; ``what`` names the source in the 422."""
    try:
        return BookCreate.model_validate(values)
    except ValidationError as error:
        problems = [
            {"loc": [str(p) for p in e["loc"]], "message": e["msg"], "type": e["type"]}
            for e in error.errors()
        ]
        raise ValidationFailed(
            f"{what} is not a valid book", details={"errors": problems}
        ) from error


def _book_data(candidate: BookCandidate, extra: BookUpdate | None) -> BookCreate:
    overrides = extra.model_dump(exclude_unset=True, mode="json") if extra else {}
    return book_data({**candidate_values(candidate), **overrides}, "The candidate")


async def _reject_duplicate(session: AsyncSession, barcode: str | None) -> None:
    existing = await books.find_by_barcode(session, barcode) if barcode else None
    if existing is not None:
        raise ConflictError(
            f"A book with barcode {barcode} already exists",
            code="barcode_exists",
            details={"book_id": str(existing)},
        )


async def download_cover(
    session: AsyncSession, fetcher: RemoteFetcher, url: str, max_bytes: int
) -> uuid.UUID | None:
    """A cover is optional: failing to get one must not lose the book."""
    try:
        return (await images.store_image(session, await fetcher.fetch(url, max_bytes=max_bytes))).id
    except AppError as error:
        logger.warning("Cover download failed for imported candidate: %s", error.message)
        return None


async def import_candidate(
    session: AsyncSession,
    fetcher: RemoteFetcher,
    candidate: BookCandidate,
    extra: BookUpdate | None,
    max_cover_bytes: int,
) -> Book:
    data = _book_data(candidate, extra)
    await _reject_duplicate(session, data.barcode)
    cover_url = candidate.cover_url
    if cover_url and "cover_image_id" not in data.model_fields_set:
        data.cover_image_id = await download_cover(session, fetcher, cover_url, max_cover_bytes)
    return await books.create_book(session, data)
