"""Add books by barcode: look up, decide whether the answer is trustworthy, create or explain.

Shared by ``add_book_by_barcode`` (one code) and ``batch_add_books_by_barcode`` (many). The
rule is "never guess": a book is created only when exactly one provider answered, or when
several answered with the same title (then the merged best-of-all record is
used). Everything else comes back as candidates plus an instruction for the agent.
"""

import uuid
from dataclasses import dataclass, field
from typing import Any, Literal

from booklib.errors import AppError, ConflictError
from booklib.mcp import present
from booklib.mcp.runtime import McpRuntime
from booklib.schemas.book import BookUpdate
from booklib.schemas.candidate import BookCandidate
from booklib.schemas.lookup import BarcodeLookup
from booklib.services import books, candidate_import, isbn, lookup
from booklib.services.analytics.health import title_key

MIN_CONFIDENCE = 0.6
Status = Literal["added", "duplicate", "ambiguous", "not_found", "invalid", "error"]

HOW_AMBIGUOUS = (
    "The providers disagree about this barcode, so nothing was added. Choose the candidate that "
    "matches the book in hand and call add_book_from_candidate with that candidate object, or "
    "call add_book with the fields you trust."
)
HOW_NOT_FOUND = (
    "No provider knows this barcode. Try provider='all' (asks every enabled provider), or "
    "lookup_text with the title and author and then add_book_from_candidate, or add_book with "
    "the fields you know (include the barcode)."
)
HOW_ERROR = (
    "Every provider failed (see message). Retry in a moment, pass another provider "
    "(list_providers shows the enabled ones), or add the book manually with add_book."
)
HOW_DUPLICATE = "Use get_book / update_book with this book_id if the record needs changes."


@dataclass
class Outcome:
    """What happened to one barcode."""

    barcode: str
    status: Status
    message: str = ""
    book_id: uuid.UUID | None = None
    title: str | None = None
    candidates: list[dict[str, Any]] = field(default_factory=list)
    how_to_continue: str | None = None

    def view(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "barcode": self.barcode,
            "status": self.status,
            "message": self.message,
            "book_id": str(self.book_id) if self.book_id else None,
            "title": self.title,
            "how_to_continue": self.how_to_continue,
        }
        if self.candidates:
            data["candidates"] = self.candidates
        return data


def _same_book(first: BookCandidate, other: BookCandidate) -> bool:
    """Same barcode, so the same edition: titles agree (a subtitle may be missing on one side).

    Authors are not compared: providers romanise names differently (Dostoevsky/Dostoyevsky).
    """
    one, two = title_key(first.title, None)[0], title_key(other.title, None)[0]
    return bool(one and two) and (one.startswith(two) or two.startswith(one))


def pick_candidate(result: BarcodeLookup) -> BookCandidate | None:
    """The one answer we trust, or None (zero, conflicting, or low-confidence answers)."""
    hits = [r.candidate for r in result.results if r.candidate is not None]
    hits = [c for c in hits if c.confidence >= MIN_CONFIDENCE]
    if len(hits) == 1:
        return hits[0]
    if len(hits) > 1 and all(_same_book(hits[0], other) for other in hits[1:]):
        return result.merged or hits[0]
    return None


def _unresolved(code: str, result: BarcodeLookup) -> Outcome:
    hits = [r.candidate for r in result.results if r.candidate is not None]
    if hits:
        return Outcome(
            code,
            "ambiguous",
            f"{len(hits)} candidates, none trusted on its own",
            candidates=[present.candidate(c) for c in hits],
            how_to_continue=HOW_AMBIGUOUS,
        )
    failures = [f"{r.provider}: {r.error}" for r in result.results if not r.ok]
    if failures and len(failures) == len(result.results):
        return Outcome(code, "error", "; ".join(failures), how_to_continue=HOW_ERROR)
    asked = ", ".join(r.provider for r in result.results) or "none enabled"
    return Outcome(
        code, "not_found", f"No record found (asked: {asked})", how_to_continue=HOW_NOT_FOUND
    )


def _added(code: str, book: Any) -> Outcome:
    return Outcome(
        code,
        "added",
        f"Added '{book.title}' by {present.byline(book.authors)}",
        book_id=book.id,
        title=book.title,
    )


def _duplicate(code: str, book_id: uuid.UUID, title: str | None) -> Outcome:
    shown = f"'{title}'" if title else "a book"
    return Outcome(
        code,
        "duplicate",
        f"Already in the collection as {shown}; nothing added",
        book_id=book_id,
        title=title,
        how_to_continue=HOW_DUPLICATE,
    )


async def _existing(rt: McpRuntime, code: str) -> Outcome | None:
    async with rt.session() as session:
        book_id = await books.find_by_barcode(session, code)
        if book_id is None:
            return None
        book = await books.get_book(session, book_id)
    return _duplicate(code, book_id, book.title)


async def create_from(
    rt: McpRuntime, code: str, found: BookCandidate, extra: BookUpdate
) -> Outcome:
    """Import ``found``; a barcode that appeared meanwhile is reported as a duplicate."""
    try:
        async with rt.session() as session:
            book = await candidate_import.import_candidate(
                session, rt.fetcher, found, extra, rt.settings.max_upload_bytes
            )
    except ConflictError as error:
        return _duplicate(code, uuid.UUID((error.details or {})["book_id"]), None)
    return _added(code, book)


async def add_by_barcode(
    rt: McpRuntime, raw_code: str, provider: str | None, extra: BookUpdate
) -> Outcome:
    """Look ``raw_code`` up and add the book when the answer is unambiguous."""
    try:
        code = isbn.normalise_barcode(raw_code).code
    except isbn.InvalidBarcode as error:
        return Outcome(
            raw_code,
            "invalid",
            str(error),
            how_to_continue="Send a valid ISBN-10, ISBN-13 or EAN-13.",
        )
    if (duplicate := await _existing(rt, code)) is not None:
        return duplicate
    async with rt.session() as session:
        result = await lookup.lookup_barcode(
            session, rt.registry, code, provider, rt.provider_timeout_s
        )
    found = pick_candidate(result)
    if found is None:
        return _unresolved(code, result)
    return await create_from(rt, code, found, extra.model_copy(update={"barcode": code}))


async def add_guarded(
    rt: McpRuntime, raw_code: str, provider: str | None, extra: BookUpdate
) -> Outcome:
    """``add_by_barcode`` that reports a service error as an ``error`` outcome (for batches)."""
    try:
        return await add_by_barcode(rt, raw_code, provider, extra)
    except AppError as error:
        return Outcome(raw_code, "error", error.message)
