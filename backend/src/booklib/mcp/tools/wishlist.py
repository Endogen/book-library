"""The wishlist: books the owner wants but does not own yet (thin adapters over
``services/wishlist.py``, the same use-cases as ``/api/v1/wishlist``).

The wishlist is owner-only as a whole, like the REST routes: every tool here needs a token (or the
local stdio user), even the read-only one and even when the server lets anonymous callers in.
"""

from datetime import date
from typing import Annotated, Any, Literal

from mcp_types import CallToolResult
from pydantic import Field

from booklib.errors import ConflictError
from booklib.mcp import present
from booklib.mcp.args import WishIdArg, parse_wish_id
from booklib.mcp.book_fields import (
    WISH_CLEARABLE,
    WISH_FIELDS,
    keyword,
    patch_of,
    with_book_fields,
)
from booklib.mcp.context import Context, runtime_of
from booklib.mcp.registry import tool
from booklib.mcp.reply import ActionableError, reply
from booklib.mcp.tools.books import store_cover
from booklib.schemas.book import BookOut
from booklib.schemas.wishlist import WishAcquire, WishCreate, WishOut, WishUpdate
from booklib.services import books, wishlist
from booklib.services.viewer import OWNER

SHOWN_TITLES = 5
# Literal of a runtime tuple (the MCP schema enum); mypy needs literal values spelled out.
WishClearable = Literal[*WISH_CLEARABLE]  # type: ignore[valid-type]


def _label(row: WishOut | BookOut) -> str:
    return f"'{row.title}' by {present.byline(row.authors)}"


def _list_summary(items: list[WishOut], total: int, offset: int) -> str:
    if not items:
        return f"No wished books on this page (total {total}); add one with add_to_wishlist"
    shown = "; ".join(f"{_label(i)} ({i.priority.value})" for i in items[:SHOWN_TITLES])
    more = " ..." if len(items) > SHOWN_TITLES else ""
    owned = sum(1 for item in items if item.owned_book_id is not None)
    note = (
        f". {owned} already owned (see owned_book_id): offer remove_from_wishlist" if owned else ""
    )
    first, last = offset + 1, offset + len(items)
    return f"{total} wished books; showing {first}-{last}: {shown}{more}{note}"


@tool("List the wishlist", read_only=True, requires_token=True)
async def list_wishlist(
    ctx: Context,
    limit: Annotated[int, Field(ge=1, le=500, description="Page size (max 500)")] = 100,
    offset: Annotated[int, Field(ge=0, description="Rows to skip (use next_offset)")] = 0,
) -> CallToolResult:
    """The owner's wishlist: books they want but do not own yet, most wanted first (priority
    high, medium, low; newest first within a priority).

    Use for "what do I want to buy", before suggesting a purchase, or to find a wishlist item id
    for update_wishlist_item / remove_from_wishlist / mark_wishlist_item_bought. `owned_book_id`
    is set on an item the collection meanwhile has (same barcode, or same title and first
    author without one): it was bought or added elsewhere, so offer to remove it. Owner-only:
    needs an API token even when the server allows anonymous reads."""
    async with runtime_of(ctx).session() as session:
        items, total = await wishlist.list_items(session, limit, offset)
    end = offset + len(items)
    return reply(
        _list_summary(items, total, offset),
        total=total,
        offset=offset,
        next_offset=end if end < total else None,
        items=[present.wish(item, row=True) for item in items],
    )


@tool("Add a book to the wishlist", open_world=True, requires_token=True)
@with_book_fields(specs=WISH_FIELDS, tail=[keyword("ctx", Context)], title_required=True)
async def add_to_wishlist(ctx: Context, **fields: Any) -> CallToolResult:
    """Put a book the owner wants (but does not own) on the wishlist. Only `title` is required.

    Use when the user says they want, would like to buy, or were recommended a book. It never
    enters the collection, the analytics or the public view. Give the barcode when known: a
    barcode that is already owned is refused (`already_owned`, with the book id) and one that is
    already wished is refused (`already_wished`, with the wishlist item id: change that one with
    update_wishlist_item instead). `cover_url` downloads a cover (skipped when it cannot be
    fetched). Returns the new `item` with its `id`."""
    rt = runtime_of(ctx)
    data = WishCreate.model_validate({k: v for k, v in fields.items() if v is not None})
    async with rt.session() as session:
        item = await wishlist.add_item(session, rt.fetcher, data, rt.settings.max_upload_bytes)
        added = await wishlist.present_one(session, item)
    return reply(
        f"Wished for {_label(added)} ({added.priority.value}; id {added.id})",
        item=present.wish(added),
    )


@tool(
    "Update a wishlist item",
    destructive=True,
    idempotent=True,
    open_world=True,
    requires_token=True,
)
@with_book_fields(
    specs=WISH_FIELDS,
    lead=[keyword("item_id", WishIdArg)],
    tail=[
        keyword(
            "clear_fields",
            Annotated[
                list[WishClearable] | None,
                Field(description="Fields to set to empty (null), e.g. ['notes', 'target_price']"),
            ],
            None,
        ),
        keyword("ctx", Context),
    ],
    title_required=False,
)
async def update_wishlist_item(ctx: Context, **arguments: Any) -> CallToolResult:
    """Change fields of one wished book; omitted fields keep their value (partial update).

    Use to re-prioritise a wish (priority high/medium/low), set the most the owner would pay
    (target_price + target_currency), add notes, or correct the wished book's details. To EMPTY a
    field list it in `clear_fields` (null cannot be sent as a value). A new barcode that is owned
    or wished elsewhere is refused with the existing id. Returns the updated `item`."""
    rt = runtime_of(ctx)
    item_id = parse_wish_id(arguments.pop("item_id"))
    patch, cover_url = patch_of(arguments)
    async with rt.session() as session:
        if cover_url:
            patch["cover_image_id"] = await store_cover(rt, session, cover_url)
        item = await wishlist.update_item(session, item_id, WishUpdate.model_validate(patch))
        updated = await wishlist.present_one(session, item)
    return reply(f"Updated the wish for {_label(updated)}", item=present.wish(updated))


@tool("Remove a book from the wishlist", destructive=True, idempotent=True, requires_token=True)
async def remove_from_wishlist(
    ctx: Context,
    item_id: WishIdArg,
    confirm: Annotated[
        bool,
        Field(description="Must be true to actually remove; false only previews what is removed"),
    ] = False,
) -> CallToolResult:
    """Remove one wished book from the wishlist (the collection is not touched). Requires
    confirm=true.

    Use when the owner no longer wants it, or got it another way (an item with
    `owned_book_id`). Without `confirm=true` nothing is removed: you get a preview, so show it to
    the user before repeating the call with confirm=true. Bought it? Prefer
    mark_wishlist_item_bought, which turns the wish into a book of the collection."""
    item_uuid = parse_wish_id(item_id)
    async with runtime_of(ctx).session() as session:
        item = await wishlist.present_one(session, await wishlist.get_item(session, item_uuid))
        view = present.wish(item, row=True)
        if not confirm:
            return reply(
                f"NOT removed yet: this would remove the wish for {_label(item)}. Call again "
                "with confirm=true to proceed.",
                removed=False,
                confirm_required=True,
                would_remove=view,
            )
        await wishlist.delete_item(session, item_uuid)
    return reply(f"Removed the wish for {_label(item)}", removed=True, item=view)


@tool("Mark a wished book as bought", requires_token=True)
async def mark_wishlist_item_bought(
    ctx: Context,
    item_id: WishIdArg,
    buy_price: Annotated[float | None, Field(ge=0, description="What was paid")] = None,
    buy_currency: Annotated[
        str | None, Field(description="ISO 4217 currency of buy_price, e.g. 'EUR'")
    ] = None,
    buy_date: Annotated[date | None, Field(description="Purchase date, YYYY-MM-DD")] = None,
    bought_at: Annotated[str | None, Field(description="Shop or place of purchase")] = None,
) -> CallToolResult:
    """The owner bought a wished book: it becomes a book of the collection with every detail
    and the cover of the wish, plus the purchase given here, and leaves the wishlist (one
    transaction; the latest live price becomes the book's first price point).

    Use when the user says they bought or received something from their wishlist. Returns the
    new `book_id` (use get_book / update_book / set_reading_status on it). When the collection
    got that barcode meanwhile nothing is created and the wish is kept: the error names the
    existing book."""
    item_uuid = parse_wish_id(item_id)
    purchase = WishAcquire.model_validate(
        {
            "buy_price": buy_price,
            "buy_currency": buy_currency,
            "buy_date": buy_date,
            "bought_at": bought_at,
        }
    )
    async with runtime_of(ctx).session() as session:
        try:
            book = await wishlist.acquire(session, item_uuid, purchase)
        except ConflictError as error:
            if error.code == "barcode_exists":
                raise _kept_because_owned(error) from error
            raise
        detail = await books.book_detail(session, book, OWNER)
    return reply(
        f"Bought: {_label(detail)} is now in the collection "
        f"(book id {detail.id}) and off the wishlist",
        book_id=str(detail.id),
        book=present.full(detail, set()),
    )


def _kept_because_owned(error: ConflictError) -> ActionableError:
    book_id = (error.details or {}).get("book_id")
    return ActionableError(
        f"{error.message} [existing book id: {book_id}], so nothing was created and the wish "
        "was kept",
        next_step="it was bought or added meanwhile: check it with get_book, then drop the wish "
        "with remove_from_wishlist (confirm=true)",
    )
