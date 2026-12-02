"""Cataloguing: barcode and text lookups, adding from candidates, providers, live prices."""

import asyncio
from typing import Annotated, Any

from mcp_types import CallToolResult
from pydantic import Field

from booklib.mcp import catalogue, present
from booklib.mcp.args import BookIdArg, parse_book_id
from booklib.mcp.book_fields import keyword, with_extra_fields
from booklib.mcp.context import Context, runtime_of
from booklib.mcp.providers_view import provider_views
from booklib.mcp.registry import tool
from booklib.mcp.reply import ActionableError, reply
from booklib.mcp.runtime import McpRuntime
from booklib.providers.base import BookCandidate
from booklib.schemas.book import BookUpdate
from booklib.services import live_prices, lookup

BATCH_LIMIT = 50
BATCH_CONCURRENCY = 4
ProviderArg = Annotated[
    str | None,
    Field(
        description="Provider key (see list_providers: 'openlibrary', 'googlebooks', 'dnb' ...), "
        "'all' to ask every enabled provider and compare, or omit for the default provider with "
        "automatic fallback to the next one"
    ),
]
Barcodes = Annotated[
    list[str],
    Field(
        description=f"ISBN-10/13 or EAN-13 codes (max {BATCH_LIMIT} per call, hyphens ok)",
        min_length=1,
        max_length=BATCH_LIMIT,
    ),
]


def _extra(arguments: dict[str, Any]) -> BookUpdate:
    """The cataloguing extras (tags, status, location ...) as the update applied on creation."""
    return BookUpdate.model_validate({k: v for k, v in arguments.items() if v is not None})


def _candidate_line(found: BookCandidate) -> str:
    return f"'{found.title}' by {present.byline(found.authors)}"


# ---------------------------------------------------------------------------- lookups


@tool("Look up a barcode", read_only=True, open_world=True, requires_token=True)
async def lookup_barcode(
    ctx: Context,
    barcode: Annotated[str, Field(description="ISBN-10, ISBN-13 or EAN-13 (hyphens ok)")],
    provider: ProviderArg = None,
) -> CallToolResult:
    """Ask the metadata providers what book a barcode is, WITHOUT adding anything.

    Use to inspect or compare provider answers (provider='all') before adding, or to check
    whether a barcode is already owned (`duplicate_book_id`). To simply add the book call
    add_book_by_barcode. Returns per-provider `results` (candidate objects), `merged` (best of
    all, with `field_sources`), the `duplicate_book_id` and the `default_provider`. A candidate
    can be passed unchanged to add_book_from_candidate. Spends provider quota: do not loop."""
    rt = runtime_of(ctx)
    async with rt.session() as session:
        found = await lookup.lookup_barcode(
            session, rt.registry, barcode, provider, rt.provider_timeout_s
        )
    if found.duplicate_book_id:
        summary = (
            f"{found.normalised_code} is already in the collection ({found.duplicate_book_id})"
        )
        how = "Already owned: use get_book / update_book with duplicate_book_id."
    elif found.merged:
        summary = f"{found.normalised_code}: {_candidate_line(found.merged)}"
        how = "To add it call add_book_by_barcode, or add_book_from_candidate with `merged`."
    else:
        summary = f"No provider returned a record for {found.normalised_code}"
        how = catalogue.HOW_NOT_FOUND
    return reply(
        summary,
        code=found.normalised_code,
        default_provider=found.default_provider,
        duplicate_book_id=found.duplicate_book_id,
        results=[
            {
                "provider": r.provider,
                "ok": r.ok,
                "error": r.error,
                "candidate": present.candidate(r.candidate) if r.candidate else None,
            }
            for r in found.results
        ],
        merged=present.candidate(found.merged) if found.merged else None,
        how_to_continue=how,
    )


@tool("Look up a book by title/author", read_only=True, open_world=True, requires_token=True)
async def lookup_text(
    ctx: Context,
    title: Annotated[str, Field(min_length=1, max_length=300, description="Title (OCR ok)")],
    author: Annotated[str | None, Field(max_length=200, description="Author, if known")] = None,
    provider: ProviderArg = None,
    limit: Annotated[int, Field(ge=1, le=10, description="Candidates per provider")] = 5,
) -> CallToolResult:
    """Search the providers by title (and author) when there is no barcode, e.g. from a photo.

    Returns `results`: per provider a ranked list of `candidates` (best first, with a
    `confidence` 0-1). Pick the right one and pass that candidate object, unchanged, to
    add_book_from_candidate. Work-level sources (Open Library, Hardcover) give no barcode.
    Spends provider quota."""
    rt = runtime_of(ctx)
    async with rt.session() as session:
        found = await lookup.lookup_text(
            session, rt.registry, title, author, provider, rt.provider_timeout_s
        )
    groups = [
        {
            "provider": g.provider,
            "ok": g.ok,
            "error": g.error,
            "candidates": [present.candidate(c) for c in g.candidates[:limit]],
        }
        for g in found.results
    ]
    ranked = [c for g in found.results for c in g.candidates]
    best = max(ranked, key=lambda c: c.confidence, default=None)
    summary = (
        f"{len(ranked)} candidates; best: {_candidate_line(best)} "
        f"(confidence {best.confidence:.2f}, {best.provider})"
        if best
        else f"No candidates found for '{title}'"
    )
    return reply(
        summary,
        results=groups,
        how_to_continue="Call add_book_from_candidate with the chosen candidate object."
        if best
        else "Try another spelling, provider='all', or add_book with the fields you know.",
    )


# ---------------------------------------------------------------------------- adding


@tool("Add a book by barcode", open_world=True)
@with_extra_fields(
    lead=[
        keyword("barcode", Annotated[str, Field(description="ISBN-10/13 or EAN-13 of the book")]),
        keyword("provider", ProviderArg, None),
    ],
    tail=[keyword("ctx", Context)],
)
async def add_book_by_barcode(ctx: Context, **arguments: Any) -> CallToolResult:
    """Look a barcode up and add the book in ONE call (the normal way to catalogue a book).

    Creates the book (with cover) only when the answer is unambiguous: exactly one provider
    answered, or several agree on title and first author. A barcode that is already owned is
    NOT added again: `status` is 'duplicate' and `book_id` points at the existing book. If the
    providers disagree (`status` 'ambiguous') or know nothing ('not_found') nothing is created and
    `how_to_continue` says what to do (candidates are listed for the ambiguous case). Optional
    extras (tags, read_status, location, notes, buy_price ...) are stored on the new book. Many
    codes at once: use batch_add_books_by_barcode. Returns `status`, `book_id`, `title`."""
    barcode = arguments.pop("barcode")
    provider = arguments.pop("provider", None)
    outcome = await catalogue.add_by_barcode(runtime_of(ctx), barcode, provider, _extra(arguments))
    if outcome.status in ("invalid", "error"):
        raise ActionableError(outcome.message, next_step=outcome.how_to_continue)
    return reply(outcome.message, **outcome.view())


@tool("Add several books by barcode", open_world=True)
@with_extra_fields(
    lead=[keyword("barcodes", Barcodes), keyword("provider", ProviderArg, None)],
    tail=[keyword("ctx", Context)],
)
async def batch_add_books_by_barcode(ctx: Context, **arguments: Any) -> CallToolResult:
    """Catalogue a pile of books: pass many ISBNs, get one result per code (max 50 per call).

    Same rules as add_book_by_barcode, applied to each code independently, so one bad code never
    stops the others (partial success). Safe to repeat: codes already owned come back as
    'duplicate'. `results[i].status` is added | duplicate | ambiguous | not_found | invalid |
    error; for anything but 'added'/'duplicate' read `how_to_continue`. The `counts` object
    summarises the run. Extras (tags, read_status, location ...) apply to every added book."""
    rt = runtime_of(ctx)
    provider = arguments.pop("provider", None)
    codes = list(dict.fromkeys(c.strip() for c in arguments.pop("barcodes") if c.strip()))
    extra = _extra(arguments)
    gate = asyncio.Semaphore(BATCH_CONCURRENCY)

    async def one(code: str) -> catalogue.Outcome:
        async with gate:
            return await catalogue.add_guarded(rt, code, provider, extra)

    outcomes = await asyncio.gather(*(one(code) for code in codes))
    counts: dict[str, int] = {}
    for outcome in outcomes:
        counts[outcome.status] = counts.get(outcome.status, 0) + 1
    parts = ", ".join(f"{n} {status}" for status, n in counts.items())
    return reply(
        f"Processed {len(codes)} codes: {parts}",
        counts=counts,
        results=[o.view() for o in outcomes],
    )


@tool("Add a book from a lookup candidate", open_world=True)
@with_extra_fields(
    lead=[
        keyword(
            "candidate",
            Annotated[
                BookCandidate,
                Field(
                    description="A candidate exactly as returned by lookup_text / lookup_barcode"
                ),
            ],
        )
    ],
    tail=[keyword("ctx", Context)],
)
async def add_book_from_candidate(ctx: Context, **arguments: Any) -> CallToolResult:
    """Create a book from a candidate that lookup_text, lookup_barcode or an 'ambiguous'
    add_book_by_barcode returned (its cover is downloaded).

    Pass the candidate object unchanged; extras (tags, read_status, location, notes, buy_price
    ...) are added on top. A barcode that is already owned returns status 'duplicate' with the
    existing book_id instead of creating a second copy. Returns `status`, `book_id`, `title`."""
    found = arguments.pop("candidate")
    outcome = await catalogue.create_from(
        runtime_of(ctx), found.barcode or "", found, _extra(arguments)
    )
    return reply(outcome.message, **outcome.view())


# ---------------------------------------------------------------------------- providers, prices


@tool("List metadata providers", read_only=True)
async def list_providers(ctx: Context) -> CallToolResult:
    """Which book-data providers exist, which are enabled, which is the default, and why one is
    unusable (`missing_config`). Call before passing a `provider` to a lookup tool, or when a
    lookup says a provider is not configured. Keys and secrets are never shown; the owner enables
    providers in the web app under Settings -> Providers."""
    views = await provider_views(runtime_of(ctx))
    active = [v["key"] for v in views if v["enabled"] and v["configured"]]
    return reply(f"{len(views)} providers, active: {', '.join(active) or 'none'}", providers=views)


@tool("Refresh live price", open_world=True)
async def refresh_live_price(ctx: Context, book_id: BookIdArg) -> CallToolResult:
    """Ask the price providers (Google Books, ISBNdb, Amazon: whichever are enabled) for the
    current price and availability of one book (by its barcode), record it in the price history
    and update the book's live price. Needs a barcode and an enabled price provider; the error
    says what is missing. Returns the new `live` block plus who `answered`, had `no_data`, or
    `failed`. Prices are per provider currency; the live block prefers in-stock offers."""
    rt: McpRuntime = runtime_of(ctx)
    async with rt.session() as session:
        refreshed = await live_prices.refresh_book(
            session, rt.registry, parse_book_id(book_id), rt.provider_timeout_s
        )
    live = refreshed.live
    summary = (
        f"Live price {live.live_price} {live.live_currency} ({live.live_availability}) "
        f"from {live.live_source}"
        if live.live_price is not None
        else "No provider returned a usable price or availability"
    )
    return reply(
        summary,
        live=live.model_dump(mode="json"),
        answered=[a.model_dump(mode="json") for a in refreshed.answered],
        no_data=refreshed.no_data,
        failed=[f.model_dump(mode="json") for f in refreshed.failed],
    )
