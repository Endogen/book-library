"""Compact JSON views of books, wishes and candidates (what an agent needs, no UI-only fields)."""

from typing import Any

from booklib.mcp.reply import compact, compact_json
from booklib.schemas.book import BookOut, BookSummary
from booklib.schemas.candidate import BookCandidate
from booklib.schemas.wishlist import WishOut

BRIEF_FIELDS = {
    "id",
    "title",
    "subtitle",
    "authors",
    "barcode",
    "publisher",
    "published_date",
    "language",
    "page_count",
    "rating",
    "read_status",
    "tags",
    "categories",
    "series_name",
    "series_index",
    "binding",
    "rarity",
    "condition",
    "buy_price",
    "buy_currency",
    "live_price",
    "live_currency",
    "is_signed",
    "is_first_edition",
}
HIDDEN_IN_FULL = {
    "cover_image_id",
    "spine_image_id",
    "spine_color",
    "files",
    "price_history",
}
RECORD_HIDDEN = {"book_id", "created_at", "updated_at"}
WISH_HIDDEN_IN_BRIEF = {"cover_image_id", "summary", "live_url", "created_at", "updated_at"}


def brief(book: BookSummary) -> dict[str, Any]:
    """One line of a list: identifying + the fields people filter and sort by."""
    view = book.model_dump(mode="json", include=BRIEF_FIELDS)
    view["has_cover"] = book.cover_image_id is not None
    view["has_file"] = book.has_file
    return _without_empty(view)


def _cover(view: dict[str, Any], cover_image_id: Any) -> dict[str, Any]:
    view["has_cover"] = cover_image_id is not None
    if cover_image_id is not None:
        view["cover_path"] = f"/api/v1/images/{cover_image_id}"
    return _without_empty(view)


def full(book: BookOut, include: set[str]) -> dict[str, Any]:
    """Every stored field; ``include`` adds ``files`` and/or ``price_history``."""
    hidden: dict[str, Any] = dict.fromkeys(HIDDEN_IN_FULL - include, True)
    records = {"__all__": dict.fromkeys(RECORD_HIDDEN, True)}
    hidden.update(readings=records, loans=records, quotes=records)
    return _cover(book.model_dump(mode="json", exclude=hidden), book.cover_image_id)


def wish(item: WishOut, *, row: bool = False) -> dict[str, Any]:
    """A wishlist item; a list ``row`` leaves out the long text and timestamps."""
    hidden = WISH_HIDDEN_IN_BRIEF if row else {"cover_image_id"}
    return _cover(item.model_dump(mode="json", exclude=hidden), item.cover_image_id)


def candidate(found: BookCandidate) -> dict[str, Any]:
    """A provider candidate; pass this object back unchanged to ``add_book_from_candidate``."""
    return _without_empty(found.model_dump(mode="json", exclude_none=True))


def _without_empty(view: dict[str, Any]) -> dict[str, Any]:
    cleaned = compact(view)
    return {key: value for key, value in cleaned.items() if value not in ([], {}, "")}


def byline(authors: list[str]) -> str:
    return (
        ", ".join(authors[:2]) + (" et al." if len(authors) > 2 else "") if authors else "unknown"
    )


def label(book: BookSummary) -> str:
    """'Title by Author (read_status)' for summary lines."""
    return f"{book.title} by {byline(book.authors)}"


MAX_FILTER_CHARS = 1500


def small_filter(group: Any) -> dict[str, Any] | None:
    """A drill-down filter tree for the agent, unless it is too long to be worth reading
    (e.g. a list of hundreds of book ids)."""
    if group is None:
        return None
    view = group.model_dump(mode="json", exclude_none=True)
    return view if len(compact_json(view)) <= MAX_FILTER_CHARS else None
