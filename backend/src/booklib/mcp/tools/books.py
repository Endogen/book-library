"""Finding, reading, creating and editing books."""

from datetime import date
from typing import Annotated, Any, Literal

from mcp_types import CallToolResult
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.mcp import present
from booklib.mcp.args import BookIdArg, OneOrMany, as_list, parse_book_id
from booklib.mcp.book_fields import (
    CLEARABLE,
    DIMENSION_FIELDS,
    fold_dimensions,
    keyword,
    with_book_fields,
)
from booklib.mcp.context import Context, runtime_of, viewer_for
from booklib.mcp.reading import reading_dates
from booklib.mcp.registry import tool
from booklib.mcp.reply import ActionableError, reply
from booklib.mcp.runtime import McpRuntime
from booklib.models.enums import Binding, Condition, Rarity, ReadStatus
from booklib.schemas.analytics import BooksPage, BooksQuery, FilterGroup
from booklib.schemas.book import BookCreate, BookPage, BookUpdate
from booklib.schemas.book_filters import SORT_KEYS, BookFilters, BookListQuery
from booklib.services import books, images
from booklib.services.analytics import drilldown
from booklib.services.viewer import OWNER, Viewer

LIST_FILTERS = (
    "author",
    "tag",
    "category",
    "rarity",
    "condition",
    "read_status",
    "binding",
    "language",
)
SHOWN_TITLES = 5
Include = Literal["files", "price_history"]
# Literal of a runtime tuple (the MCP schema enum); mypy needs literal values spelled out.
Clearable = Literal[*CLEARABLE]  # type: ignore[valid-type]


# ---------------------------------------------------------------------------- search


def _filters(arguments: dict[str, Any]) -> BookFilters:
    values = {key: value for key, value in arguments.items() if value is not None}
    for name in LIST_FILTERS:
        if name in values:
            values[name] = as_list(values[name])
    return BookFilters(**values)


async def _search_page(
    session: AsyncSession,
    filters: BookFilters,
    tree: FilterGroup | None,
    sort: str | None,
    limit: int,
    offset: int,
    viewer: Viewer,
) -> BookPage | BooksPage:
    if tree is not None:
        body = BooksQuery(filter=tree, book_filters=filters, sort=sort, limit=limit, offset=offset)
        return await drilldown.list_books(session, body, viewer)
    query = BookListQuery(**filters.model_dump(), sort=sort, limit=limit, offset=offset)
    items, total = await books.list_books(session, query, viewer)
    return BookPage(items=items, total=total, limit=limit, offset=offset)


def _search_summary(page: BookPage | BooksPage) -> str:
    if not page.items:
        return (
            f"No books match (total {page.total}). Loosen the filters; list_facets shows the "
            "valid tags, categories and author spellings, and `query` matches partial names."
        )
    first, last = page.offset + 1, page.offset + len(page.items)
    shown = "; ".join(present.label(book) for book in page.items[:SHOWN_TITLES])
    more = " ..." if len(page.items) > SHOWN_TITLES else ""
    return f"{page.total} books match; showing {first}-{last}: {shown}{more}"


@tool("Search books", read_only=True)
async def search_books(
    ctx: Context,
    query: Annotated[
        str | None,
        Field(
            description="Free text over title, subtitle, authors, summary, tags and categories "
            "(typo tolerant, partial names work: 'Pratchett', 'dune herbert')"
        ),
    ] = None,
    author: Annotated[
        OneOrMany[str] | None,
        Field(description="EXACT author name as stored (all given must match); see list_facets"),
    ] = None,
    tag: Annotated[OneOrMany[str] | None, Field(description="Tag(s); all must be present")] = None,
    category: Annotated[
        OneOrMany[str] | None, Field(description="Category/ies; all must be present")
    ] = None,
    read_status: Annotated[
        OneOrMany[ReadStatus] | None, Field(description="Reading status; any of the given")
    ] = None,
    rarity: Annotated[OneOrMany[Rarity] | None, Field(description="Any of the given")] = None,
    condition: Annotated[OneOrMany[Condition] | None, Field(description="Any of the given")] = None,
    binding: Annotated[OneOrMany[Binding] | None, Field(description="Any of the given")] = None,
    language: Annotated[
        OneOrMany[str] | None, Field(description="ISO 639-1 code(s) like 'en'; any of the given")
    ] = None,
    has_file: Annotated[bool | None, Field(description="Only books with a digital copy")] = None,
    signed: Annotated[bool | None, Field(description="Only signed (true) / unsigned books")] = None,
    first_edition: Annotated[bool | None, Field(description="Only first editions")] = None,
    rating_min: Annotated[float | None, Field(description="Minimum personal rating (0-5)")] = None,
    pages_min: Annotated[int | None, Field(description="Minimum page count")] = None,
    pages_max: Annotated[int | None, Field(description="Maximum page count")] = None,
    year_min: Annotated[int | None, Field(description="Earliest publication year")] = None,
    year_max: Annotated[int | None, Field(description="Latest publication year")] = None,
    price_min: Annotated[float | None, Field(description="Minimum purchase price")] = None,
    price_max: Annotated[float | None, Field(description="Maximum purchase price")] = None,
    sort: Annotated[
        str | None,
        Field(
            description=f"One of {', '.join(SORT_KEYS)}, relevance; prefix '-' for descending "
            "(e.g. '-rating'). Default: relevance with `query`, else title"
        ),
    ] = None,
    filter: Annotated[
        FilterGroup | None,
        Field(
            description="Advanced: an analytics filter tree, AND-ed with the arguments above. "
            "Use the `filter` of a get_data_quality_report check or an insight to list its "
            'books, e.g. {"op":"and","children":[{"field":"has_cover","op":"eq","value":false}]}'
        ),
    ] = None,
    limit: Annotated[int, Field(ge=1, le=100, description="Page size (max 100)")] = 25,
    offset: Annotated[int, Field(ge=0, description="Rows to skip (use next_offset)")] = 0,
) -> CallToolResult:
    """Find books in the collection and get compact summaries (id, title, authors, status ...).

    Use this FIRST for any question about what the owner has: "which unread books by Pratchett",
    "books without a cover" (with `filter`), "everything tagged 'to-lend'". Use `query` for words
    (also partial author names), `author` only for an exact stored name. Returns `items`
    (compact rows; pass an item's `id` to get_book/update_book/...), `total`, and `next_offset`
    (absent on the last page; otherwise call again with offset=next_offset). For counts and sums
    over many books prefer analytics_query instead of paging through all rows."""
    arguments = {
        "q": query,
        "author": author,
        "tag": tag,
        "category": category,
        "read_status": read_status,
        "rarity": rarity,
        "condition": condition,
        "binding": binding,
        "language": language,
        "has_file": has_file,
        "signed": signed,
        "first_edition": first_edition,
        "rating_min": rating_min,
        "pages_min": pages_min,
        "pages_max": pages_max,
        "year_min": year_min,
        "year_max": year_max,
        "price_min": price_min,
        "price_max": price_max,
    }
    async with runtime_of(ctx).session() as session:
        page = await _search_page(
            session, _filters(arguments), filter, sort, limit, offset, viewer_for(ctx)
        )
    end = page.offset + len(page.items)
    return reply(
        _search_summary(page),
        total=page.total,
        offset=page.offset,
        next_offset=end if end < page.total else None,
        items=[present.brief(book) for book in page.items],
    )


# ---------------------------------------------------------------------------- read one


@tool("Get one book", read_only=True)
async def get_book(
    ctx: Context,
    book_id: Annotated[str | None, Field(description="Book id (UUID) from search_books")] = None,
    barcode: Annotated[
        str | None, Field(description="Alternative to book_id: the ISBN/EAN of the book")
    ] = None,
    include: Annotated[
        list[Include] | None,
        Field(description="Extra sections: 'files' (digital copies), 'price_history'"),
    ] = None,
) -> CallToolResult:
    """Get the full record of one book (every stored field).

    Use after search_books when you need details (summary, prices, dates, notes, location) or
    to look a book up by ISBN. Give `book_id` or `barcode`. `include` adds the digital copies
    (`files`) and the live-price history. Returns the book as `book`; a missing book is an
    error that tells you to use search_books."""
    if (book_id is None) == (barcode is None):
        raise ActionableError(
            "Give exactly one of book_id or barcode",
            next_step="call search_books to find the id, or pass the ISBN as barcode",
        )
    async with runtime_of(ctx).session() as session:
        if barcode is not None:
            book = await books.get_book_by_barcode(session, barcode)
        else:
            book = await books.get_book(session, parse_book_id(book_id or ""))
        detail = await books.book_detail(session, book, viewer_for(ctx))
    return reply(
        f"{detail.title} by {present.byline(detail.authors)} ({detail.read_status.value})",
        book=present.full(detail, set(include or [])),
    )


# ---------------------------------------------------------------------------- create / edit


async def _cover_id(rt: McpRuntime, session: AsyncSession, url: str) -> Any:
    """Download a cover through the SSRF-safe fetcher and store it (deduplicated)."""
    data = await rt.fetcher.fetch(url, max_bytes=rt.settings.max_upload_bytes)
    return (await images.store_image(session, data)).id


def _field_values(arguments: dict[str, Any]) -> dict[str, Any]:
    return {k: v for k, v in arguments.items() if v is not None and k != "cover_url"}


async def _with_dimensions(
    session: AsyncSession, book_id: Any, patch: dict[str, Any]
) -> dict[str, Any]:
    """Turn flat dimension arguments into one ``dimensions`` entry that keeps untouched axes."""
    if not any(name in patch for name in DIMENSION_FIELDS):
        return patch
    current = (await books.get_book(session, book_id)).dimensions
    return fold_dimensions(patch, current)


@tool("Add a book manually", open_world=True)
@with_book_fields(tail=[keyword("ctx", Context)], title_required=True)
async def add_book(ctx: Context, **fields: Any) -> CallToolResult:
    """Create a book from fields you know. Only `title` is required.

    Use when the book has no barcode or the lookup tools found nothing; for anything with an
    ISBN prefer add_book_by_barcode (it fills in publisher, pages, cover ...). A `barcode` that
    is already in the collection is refused with the existing book's id. `cover_url` downloads a
    cover. Returns the created book (`book`, with its new `id`)."""
    rt = runtime_of(ctx)
    cover_url = fields.get("cover_url")
    data = BookCreate.model_validate(fold_dimensions(_field_values(fields)))
    async with rt.session() as session:
        if cover_url:
            data.cover_image_id = await _cover_id(rt, session, cover_url)
        created = await books.book_detail(session, await books.create_book(session, data), OWNER)
    return reply(f"Added '{created.title}' (id {created.id})", book=present.full(created, set()))


@tool("Update a book", destructive=True, idempotent=True, open_world=True)
@with_book_fields(
    lead=[keyword("book_id", BookIdArg)],
    tail=[
        keyword(
            "clear_fields",
            Annotated[
                list[Clearable] | None,
                Field(description="Fields to set to empty (null), e.g. ['rating', 'lent_to']"),
            ],
            None,
        ),
        keyword("ctx", Context),
    ],
    title_required=False,
)
async def update_book(ctx: Context, **arguments: Any) -> CallToolResult:
    """Change fields of one book; omitted fields keep their value (partial update).

    Use to correct metadata, set location/notes/price, or lend a book. Pass only the fields to
    change. To EMPTY a field list it in `clear_fields` (null cannot be sent as a value).
    `tags`/`categories` replace the whole list: use add_tags/remove_tags to adjust them, and
    set_reading_status / rate_book for status and rating. Returns the updated book."""
    rt = runtime_of(ctx)
    book_id = parse_book_id(arguments.pop("book_id"))
    clear = {name: None for name in arguments.pop("clear_fields", None) or []}
    if "cover_url" in clear:  # the cover is stored as an image reference, not as a URL
        clear["cover_image_id"] = clear.pop("cover_url")
    cover_url = arguments.get("cover_url")
    patch = {**_field_values(arguments), **clear}
    if not patch and not cover_url:
        raise ActionableError(
            "Nothing to change: no fields were given",
            next_step="pass at least one field to set, or clear_fields to empty some",
        )
    async with rt.session() as session:
        if cover_url:
            patch["cover_image_id"] = await _cover_id(rt, session, cover_url)
        patch = await _with_dimensions(session, book_id, patch)
        updated = await books.update_book(session, book_id, BookUpdate.model_validate(patch))
        detail = await books.book_detail(session, updated, OWNER)
    return reply(f"Updated '{detail.title}'", book=present.full(detail, set()))


@tool("Delete a book", destructive=True, idempotent=True)
async def delete_book(
    ctx: Context,
    book_id: BookIdArg,
    confirm: Annotated[
        bool,
        Field(description="Must be true to actually delete; false only previews what is deleted"),
    ] = False,
) -> CallToolResult:
    """Permanently delete one book with its files and price history. Requires confirm=true.

    Without `confirm=true` nothing is deleted: you get a preview of exactly what would be
    removed, so show it to the user and ask before repeating the call with confirm=true.
    Deleting cannot be undone (export_collection first if unsure)."""
    book_uuid = parse_book_id(book_id)
    async with runtime_of(ctx).session() as session:
        detail = await books.get_book_detail(session, book_uuid, OWNER)
        preview = present.brief(detail)
        title = f"'{detail.title}' by {present.byline(detail.authors)}"
        if not confirm:
            return reply(
                f"NOT deleted yet: this would permanently delete {title} and "
                f"{len(detail.files)} digital file(s). Call again with confirm=true to proceed.",
                deleted=False,
                confirm_required=True,
                would_delete=preview,
                digital_files=[f.filename for f in detail.files],
            )
        await books.delete_book(session, book_uuid)
    return reply(f"Deleted {title}", deleted=True, book=preview)


# ---------------------------------------------------------------------------- small edits


@tool("Set reading status", idempotent=True)
async def set_reading_status(
    ctx: Context,
    book_id: BookIdArg,
    status: Annotated[ReadStatus, Field(description="New reading status")],
    started_date: Annotated[
        date | None, Field(description="When reading began (YYYY-MM-DD); default: today/kept")
    ] = None,
    read_date: Annotated[
        date | None, Field(description="When it was finished (YYYY-MM-DD); default: today")
    ] = None,
) -> CallToolResult:
    """Mark a book unread, reading, read or abandoned and keep its dates consistent.

    'reading' sets started_date (today unless given); 'read' sets read_date (today unless given)
    and keeps an existing started_date; 'abandoned' keeps the start; 'unread' clears both dates.
    Use this instead of update_book so the reading statistics stay correct."""
    book_uuid = parse_book_id(book_id)
    async with runtime_of(ctx).session() as session:
        current = await books.get_book(session, book_uuid)
        dates = reading_dates(
            status,
            today=date.today(),
            current_started=current.started_date,
            started=started_date,
            finished=read_date,
        )
        patch = BookUpdate.model_validate({"read_status": status, **dates})
        updated = await books.update_book(session, book_uuid, patch)
    return reply(
        f"'{updated.title}' is now {status.value}",
        id=str(updated.id),
        read_status=status.value,
        started_date=updated.started_date,
        read_date=updated.read_date,
    )


@tool("Rate a book", idempotent=True)
async def rate_book(
    ctx: Context,
    book_id: BookIdArg,
    rating: Annotated[
        float | None,
        Field(ge=0, le=5, description="Personal rating 0-5 (one decimal); null removes it"),
    ],
) -> CallToolResult:
    """Set (or clear) the owner's personal rating of a book, 0 to 5 in steps of 0.1.

    Use when the user says how much they liked a book ("give it 4.5 stars"); pass null to remove
    a rating. Finished books usually also want set_reading_status('read'). Returns the stored
    rating."""
    book_uuid = parse_book_id(book_id)
    async with runtime_of(ctx).session() as session:
        patch = BookUpdate.model_validate({"rating": rating})
        updated = await books.update_book(session, book_uuid, patch)
    shown = "removed" if rating is None else f"set to {rating:g}"
    return reply(
        f"Rating of '{updated.title}' {shown}",
        id=str(updated.id),
        rating=None if updated.rating is None else float(updated.rating),
    )
