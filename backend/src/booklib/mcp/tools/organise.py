"""Tidying: bulk tag / category edits, facets, duplicate detection."""

from collections.abc import Callable
from typing import Annotated, Any, Literal

from mcp.server.mcpserver.exceptions import ToolError
from mcp_types import CallToolResult
from pydantic import Field
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import AppError
from booklib.mcp import duplicates
from booklib.mcp.args import BookIdsArg, parse_book_id
from booklib.mcp.context import Context, runtime_of
from booklib.mcp.registry import tool
from booklib.mcp.reply import reply
from booklib.mcp.runtime import McpRuntime
from booklib.models import Book
from booklib.schemas.book import BookUpdate
from booklib.services import books, facets

Patch = Callable[[Book], dict[str, Any]]
FacetKind = Literal["tags", "categories", "authors", "languages", "publishers"]
TagList = Annotated[
    list[str], Field(min_length=1, max_length=50, description="Tags, e.g. ['to-lend', 'signed']")
]


def merge_tags(current: list[str], additions: list[str]) -> list[str]:
    """Add ``additions`` (case-insensitively new ones only), keeping the existing order."""
    known = {tag.casefold() for tag in current}
    fresh: dict[str, str] = {}
    for tag in additions:
        if tag.casefold() not in known:
            fresh.setdefault(tag.casefold(), tag)
    return [*current, *fresh.values()]


def drop_tags(current: list[str], removals: list[str]) -> list[str]:
    gone = {tag.casefold() for tag in removals}
    return [tag for tag in current if tag.casefold() not in gone]


async def _apply_one(session: AsyncSession, raw_id: str, make_patch: Patch) -> dict[str, Any]:
    try:
        book_id = parse_book_id(raw_id)
        book = await books.get_book(session, book_id)
        patch = BookUpdate.model_validate(make_patch(book))
        updated = await books.update_book(session, book_id, patch)
    except (AppError, ToolError) as error:
        message = error.message if isinstance(error, AppError) else str(error)
        return {"id": raw_id, "ok": False, "error": message}
    return {
        "id": raw_id,
        "ok": True,
        "title": updated.title,
        "tags": updated.tags,
        "categories": updated.categories,
    }


async def apply_each(rt: McpRuntime, ids: list[str], make_patch: Patch) -> list[dict[str, Any]]:
    """Apply ``make_patch`` to every book; a failing id is reported, the others still change."""
    results = []
    async with rt.session() as session:
        for raw_id in dict.fromkeys(ids):
            results.append(await _apply_one(session, raw_id, make_patch))
    return results


def _bulk_reply(verb: str, results: list[dict[str, Any]]) -> CallToolResult:
    done = sum(1 for r in results if r["ok"])
    failed = len(results) - done
    note = f"; {failed} failed (see results)" if failed else ""
    return reply(f"{verb} {done} of {len(results)} books{note}", changed=done, results=results)


@tool("Add tags to books", idempotent=True)
async def add_tags(ctx: Context, book_ids: BookIdsArg, tags: TagList) -> CallToolResult:
    """Add tags to one or many books at once; existing tags are kept, duplicates ignored
    (case-insensitive). Use for "tag these 5 books 'to-lend'". Each book is reported
    separately (`results[i].ok`), so unknown ids do not stop the others."""
    results = await apply_each(
        runtime_of(ctx), book_ids, lambda book: {"tags": merge_tags(book.tags, tags)}
    )
    return _bulk_reply(f"Added {', '.join(tags)} to", results)


@tool("Remove tags from books", destructive=True, idempotent=True)
async def remove_tags(ctx: Context, book_ids: BookIdsArg, tags: TagList) -> CallToolResult:
    """Remove tags from one or many books (case-insensitive); tags a book does not have are
    ignored. Returns the remaining tags per book."""
    results = await apply_each(
        runtime_of(ctx), book_ids, lambda book: {"tags": drop_tags(book.tags, tags)}
    )
    return _bulk_reply(f"Removed {', '.join(tags)} from", results)


@tool("Set categories", destructive=True, idempotent=True)
async def set_categories(
    ctx: Context,
    book_ids: BookIdsArg,
    categories: Annotated[
        list[str],
        Field(
            max_length=50,
            description="The COMPLETE category list (replaces the old one); [] clears",
        ),
    ],
) -> CallToolResult:
    """Replace the categories (genres) of one or many books with exactly the given list.
    list_facets(kinds=['categories']) shows the spellings already in use; reuse them so the
    collection stays consistent."""
    results = await apply_each(runtime_of(ctx), book_ids, lambda book: {"categories": categories})
    return _bulk_reply("Set categories on", results)


@tool("List facets", read_only=True)
async def list_facets(
    ctx: Context,
    kinds: Annotated[
        list[FacetKind] | None,
        Field(description="Which lists to return; default: all of them"),
    ] = None,
    limit: Annotated[int, Field(ge=1, le=500, description="Values per list, most used first")] = 30,
) -> CallToolResult:
    """The distinct tags, categories, authors, languages and publishers in use, with counts.

    Use before filtering (to learn exact author/tag spellings for search_books), before tagging
    (reuse existing tags), and to see what the collection is about. Each list is a
    value -> number-of-books object, most used first."""
    async with runtime_of(ctx).session() as session:
        found = await facets.get_facets(session, limit)
    wanted = kinds or ["tags", "categories", "authors", "languages", "publishers"]
    lists = {kind: {item.value: item.count for item in getattr(found, kind)} for kind in wanted}
    sizes = ", ".join(f"{len(values)} {kind}" for kind, values in lists.items())
    return reply(f"Facets ({sizes}; up to {limit} each)", **lists)


@tool("Find duplicates", read_only=True)
async def find_duplicates(ctx: Context) -> CallToolResult:
    """Find books that probably exist twice, plus other identity problems worth fixing.

    Returns three lists: `same_title_and_author` (groups of books with the same normalised title
    and first author), `near_identical_barcodes` (barcodes one digit or swap apart, or sharing an
    ISBN-10: usually typos) and `author_spellings` (the same author written several ways).
    Fix with update_book (rename authors, correct a barcode) or delete_book on the extra copy
    (confirm=true after showing the user). get_data_quality_report has the wider checklist."""
    async with runtime_of(ctx).session() as session:
        found = await duplicates.find(session)
    counts = {key: len(groups) for key, groups in found.items()}
    summary = (
        "No duplicates or near-duplicates found"
        if not any(counts.values())
        else "Found " + ", ".join(f"{n} {key.replace('_', ' ')}" for key, n in counts.items() if n)
    )
    return reply(summary, **found)
