"""One table of editable book fields drives the signatures of ``add_book`` and ``update_book``
(and, with the wish's own fields, of ``add_to_wishlist`` and ``update_wishlist_item``).

The tools take flat, typed, documented arguments (not a nested object); the table keeps the two
tools identical without copy-pasted parameter lists. The values are validated by the same
``BookCreate`` / ``BookUpdate`` models as the REST API.
"""

import inspect
from collections.abc import Callable, Collection, Sequence
from dataclasses import dataclass
from datetime import date
from typing import Annotated, Any

from mcp_types import CallToolResult
from pydantic import Field

from booklib.mcp.reply import ActionableError
from booklib.models.enums import Binding, Condition, Rarity, ReadStatus, WishPriority


@dataclass(frozen=True)
class FieldSpec:
    name: str
    type: Any
    description: str


BOOK_FIELDS: tuple[FieldSpec, ...] = (
    FieldSpec("title", str, "Title of the book"),
    FieldSpec("subtitle", str, "Subtitle"),
    FieldSpec("authors", list[str], "Authors in 'First Last' form, e.g. ['Terry Pratchett']"),
    FieldSpec("barcode", str, "ISBN-10, ISBN-13 or EAN-13 (digits, hyphens ok); stored as EAN-13"),
    FieldSpec("isbn10", str, "ISBN-10 (derived from the barcode when omitted)"),
    FieldSpec("publisher", str, "Publisher"),
    FieldSpec("published_date", str, "Publication date: YYYY, YYYY-MM or YYYY-MM-DD"),
    FieldSpec("language", str, "ISO 639-1 two-letter language code in lower case, e.g. 'en'"),
    FieldSpec("page_count", int, "Number of pages"),
    FieldSpec("summary", str, "Blurb / description"),
    FieldSpec("series_name", str, "Series the book belongs to"),
    FieldSpec("series_index", float, "Volume number within the series (e.g. 2 or 2.5)"),
    FieldSpec("edition", str, "Edition statement, e.g. 'First edition, 1954'"),
    FieldSpec("binding", Binding, "Physical form"),
    FieldSpec("height_mm", float, "Cover height in millimetres, e.g. 198 (1-1000)"),
    FieldSpec("width_mm", float, "Cover width in millimetres, e.g. 129 (1-1000)"),
    FieldSpec("thickness_mm", float, "Spine thickness (depth) in millimetres, e.g. 30 (1-1000)"),
    FieldSpec("rarity", Rarity, "How rare the copy is"),
    FieldSpec("rating", float, "Personal rating 0-5 in steps of 0.1"),
    FieldSpec("tags", list[str], "Free-form tags (the full list, not additions: see add_tags)"),
    FieldSpec("categories", list[str], "Categories / genres (the full list)"),
    FieldSpec("condition", Condition, "Condition of the copy"),
    FieldSpec("buy_price", float, "Purchase price"),
    FieldSpec("buy_currency", str, "ISO 4217 currency of buy_price, upper case, e.g. 'EUR'"),
    FieldSpec("buy_date", date, "Purchase date, YYYY-MM-DD"),
    FieldSpec("bought_at", str, "Shop or place of purchase"),
    FieldSpec("is_signed", bool, "True when the copy is signed"),
    FieldSpec("is_first_edition", bool, "True for a first edition"),
    FieldSpec("read_status", ReadStatus, "Reading status (see set_reading_status for dates)"),
    FieldSpec("started_date", date, "Date reading started, YYYY-MM-DD"),
    FieldSpec("read_date", date, "Date reading finished, YYYY-MM-DD"),
    FieldSpec("location", str, "Physical place, e.g. 'Living room, shelf 3'"),
    FieldSpec("lent_to", str, "Person the book is currently lent to"),
    FieldSpec("notes", str, "Private notes"),
    FieldSpec(
        "review", str, "The owner's review: what they thought of the book (public, like rating)"
    ),
    FieldSpec("current_page", int, "Page the owner is on; kept only while the book is being read"),
    FieldSpec("cover_url", str, "Public http(s) URL of a cover image; it is downloaded and stored"),
)
FIELD_NAMES = tuple(spec.name for spec in BOOK_FIELDS)
DIMENSION_FIELDS = ("height_mm", "width_mm", "thickness_mm")
CLEARABLE = tuple(name for name in FIELD_NAMES if name != "title")


def fold_dimensions(
    values: dict[str, Any], current: dict[str, Any] | None = None
) -> dict[str, Any]:
    """Flat ``height_mm`` / ``width_mm`` / ``thickness_mm`` -> the book's one ``dimensions`` object.

    Axes the caller did not mention keep their ``current`` value; a ``None`` empties its axis.
    """
    folded = {k: v for k, v in values.items() if k not in DIMENSION_FIELDS}
    given = {k: values[k] for k in DIMENSION_FIELDS if k in values}
    if given:
        merged = {**(current or {}), **given}
        folded["dimensions"] = {k: v for k, v in merged.items() if v is not None} or None
    return folded


def field_values(arguments: dict[str, Any]) -> dict[str, Any]:
    """The fields that were given (an omitted argument arrives as None); the cover URL is not a
    stored field but an image to download."""
    return {k: v for k, v in arguments.items() if v is not None and k != "cover_url"}


def patch_of(arguments: dict[str, Any]) -> tuple[dict[str, Any], str | None]:
    """An update's arguments (with ``clear_fields``) -> (values to store, cover URL to fetch)."""
    clear = {name: None for name in arguments.pop("clear_fields", None) or []}
    if "cover_url" in clear:  # the cover is stored as an image reference, not as a URL
        clear["cover_image_id"] = clear.pop("cover_url")
    cover_url = arguments.get("cover_url")
    patch = {**field_values(arguments), **clear}
    if not patch and not cover_url:
        raise ActionableError(
            "Nothing to change: no fields were given",
            next_step="pass at least one field to set, or clear_fields to empty some",
        )
    return patch, cover_url


def keyword(
    name: str, annotation: Any, default: Any = inspect.Parameter.empty
) -> inspect.Parameter:
    return inspect.Parameter(
        name, inspect.Parameter.KEYWORD_ONLY, annotation=annotation, default=default
    )


def _field_parameter(spec: FieldSpec, *, required: bool) -> inspect.Parameter:
    kind = spec.type if required else spec.type | None
    # The type is only known at runtime: this builds a signature for the MCP SDK to read.
    annotation = Annotated[kind, Field(description=spec.description)]  # type: ignore[valid-type]
    return keyword(spec.name, annotation, inspect.Parameter.empty if required else None)


def with_fields(
    specs: Sequence[FieldSpec],
    *,
    lead: Sequence[inspect.Parameter] = (),
    tail: Sequence[inspect.Parameter] = (),
    required: Collection[str] = (),
) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    """Give ``fn`` the signature ``lead + specs + tail`` (all keyword-only, flat and documented)."""

    def decorator(fn: Callable[..., Any]) -> Callable[..., Any]:
        fields = [_field_parameter(spec, required=spec.name in required) for spec in specs]
        parameters = [*lead, *fields, *tail]
        # Functions do carry __signature__ (inspect reads it), typeshed's Callable does not.
        fn.__signature__ = inspect.Signature(  # type: ignore[attr-defined]
            parameters, return_annotation=CallToolResult
        )
        fn.__annotations__ = {p.name: p.annotation for p in parameters}
        fn.__annotations__["return"] = CallToolResult
        return fn

    return decorator


def with_book_fields(
    *,
    lead: Sequence[inspect.Parameter] = (),
    tail: Sequence[inspect.Parameter] = (),
    title_required: bool,
    specs: Sequence[FieldSpec] = BOOK_FIELDS,
) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    """Every editable book field (``add_book`` / ``update_book``); ``specs=WISH_FIELDS`` for the
    wishlist tools."""
    required = {"title"} if title_required else set()
    return with_fields(specs, lead=lead, tail=tail, required=required)


EXTRA_NAMES = ("tags", "read_status", "location", "notes", "buy_price", "buy_currency")
EXTRA_FIELDS = tuple(spec for spec in BOOK_FIELDS if spec.name in EXTRA_NAMES)


def with_extra_fields(
    *, lead: Sequence[inspect.Parameter] = (), tail: Sequence[inspect.Parameter] = ()
) -> Callable[[Callable[..., Any]], Callable[..., Any]]:
    """The few fields worth setting while cataloguing (``add_book_by_barcode`` and friends)."""
    return with_fields(EXTRA_FIELDS, lead=lead, tail=tail)


# The wished book's metadata (the columns a wish shares with a book) plus the wish's own fields.
WISH_BOOK_NAMES = (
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
    "series_name",
    "series_index",
    "categories",
    "binding",
    "cover_url",
)
WISH_FIELDS: tuple[FieldSpec, ...] = (
    *(spec for spec in BOOK_FIELDS if spec.name in WISH_BOOK_NAMES),
    FieldSpec("priority", WishPriority, "How much it is wanted: high, medium (default) or low"),
    FieldSpec("target_price", float, "The most the owner would pay"),
    FieldSpec("target_currency", str, "ISO 4217 currency of target_price, upper case, e.g. 'EUR'"),
    FieldSpec("list_price", float, "Publisher / shop list price"),
    FieldSpec("list_currency", str, "ISO 4217 currency of list_price, e.g. 'EUR'"),
    FieldSpec("notes", str, "Why it is wanted, which edition, where to look (private)"),
)
WISH_CLEARABLE = tuple(spec.name for spec in WISH_FIELDS if spec.name not in ("title", "priority"))
