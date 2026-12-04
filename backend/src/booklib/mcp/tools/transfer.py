"""Getting data out (export links) and in (CSV text) without moving big files through the chat."""

import base64
import io
from typing import Annotated, Any

from mcp_types import CallToolResult
from pydantic import Field

from booklib.exporting.export import ExportOptions, download_name
from booklib.exporting.importer import ImportOptions
from booklib.exporting.sources.columns import parse_mapping
from booklib.mcp.args import parse_book_id
from booklib.mcp.caller import BASE_URL_KEY
from booklib.mcp.context import Context, caller_for, runtime_of
from booklib.mcp.registry import tool
from booklib.mcp.reply import ActionableError, reply
from booklib.mcp.runtime import McpRuntime
from booklib.schemas.transfer import CsvFlavour, ImportResult, Strategy
from booklib.services import export_links, transfer

MAX_CSV_BYTES = 1024 * 1024
PREVIEW_ROWS = 20


def _base_url(ctx: Context) -> str | None:
    request = ctx.request_context.request
    return request.scope.get(BASE_URL_KEY) if request is not None else None


async def _selection(
    rt: McpRuntime, ids: list[str] | None, files: bool, images: bool
) -> tuple[ExportOptions, export_links.Estimate]:
    options = ExportOptions(
        None if ids is None else tuple(dict.fromkeys(parse_book_id(i) for i in ids)),
        files,
        images,
    )
    async with rt.session() as session:
        if options.ids and (missing := await export_links.missing_ids(session, options.ids)):
            raise ActionableError(
                f"{len(missing)} selected book id(s) do not exist: {', '.join(missing[:5])}",
                next_step="call search_books to find the right ids, or omit book_ids to export "
                "everything",
            )
        return options, await export_links.estimate(session, options)


async def _inline(rt: McpRuntime, options: ExportOptions) -> dict[str, Any] | None:
    """The archive as base64 when it really is small (<= 1 MiB); None when it is not."""
    source = await transfer.export_archive(rt.session_factory, rt.registry, options)
    try:
        data = source.read(export_links.INLINE_LIMIT_BYTES + 1)
    finally:
        source.close()
    if len(data) > export_links.INLINE_LIMIT_BYTES:
        return None
    return {
        "filename": download_name(),
        "size_bytes": len(data),
        "base64": base64.b64encode(data).decode(),
    }


@tool("Export the collection", requires_token=True, read_only=True)
async def export_collection(
    ctx: Context,
    book_ids: Annotated[
        list[str] | None,
        Field(max_length=500, description="Only these books (ids from search_books); default all"),
    ] = None,
    include_files: Annotated[
        bool, Field(description="Include digital copies (epub/pdf ...)")
    ] = True,
    include_images: Annotated[bool, Field(description="Include covers")] = True,
    inline_base64: Annotated[
        bool, Field(description="Return the archive itself as base64 (only if <= 1 MiB)")
    ] = False,
) -> CallToolResult:
    """Prepare a backup of the collection (or a selection) as a `.codex` archive.

    Returns a short-lived signed `download.url` (valid ~10 minutes, usable ONCE, no further login
    needed: hand it to the user, or fetch it yourself with a plain GET) and an `estimate` of the
    size. The link dies if the API token you used is revoked.
    The archive is a ZIP with books.jsonl, covers and digital copies (format in docs/
    EXPORT_FORMAT.md) and can be re-imported with the web app. Large archives are never sent
    inline; `inline_base64=true` embeds the file only for selections up to 1 MiB."""
    rt = runtime_of(ctx)
    options, size = await _selection(rt, book_ids, include_files, include_images)
    inline = (
        await _inline(rt, options) if inline_base64 and size.approx_bytes <= 1024 * 1024 else None
    )
    async with rt.session() as session:
        token = await export_links.sign(session, rt.settings, options, caller_for(ctx).token_id)
    download = export_links.link(rt.settings, _base_url(ctx), token)
    note = (
        "inline archive included"
        if inline
        else f"download within {rt.settings.export_link_ttl_s // 60} minutes (link expires)"
    )
    return reply(
        f"Export of {size.books} books, about {size.approx_bytes:,} bytes: {note}",
        estimate=size.view(),
        download=download,
        expires_in_s=rt.settings.export_link_ttl_s,
        inline=inline,
    )


def _import_view(result: ImportResult) -> dict[str, Any]:
    data = result.model_dump(mode="json")
    preview = data.pop("items_preview", None) or []
    data["items_preview"] = preview[:PREVIEW_ROWS]
    data["preview_truncated"] = len(preview) > PREVIEW_ROWS
    return data


@tool("Import books from CSV text", destructive=True, idempotent=True)
async def import_books_from_csv_text(
    ctx: Context,
    csv_text: Annotated[
        str, Field(min_length=1, description="The CSV content including its header row (max 1 MiB)")
    ],
    dry_run: Annotated[
        bool, Field(description="True (default) only reports what WOULD happen; false applies it")
    ] = True,
    strategy: Annotated[
        Strategy, Field(description="'skip' leaves existing books alone; 'update' merges new data")
    ] = Strategy.skip,
    source: Annotated[CsvFlavour, Field(description="auto | goodreads | generic")] = "auto",
    mapping: Annotated[
        dict[str, str] | None,
        Field(description='Optional {"csv header": "book field"} for non-standard headers'),
    ] = None,
) -> CallToolResult:
    """Import books from CSV text (a Goodreads export or any spreadsheet with title/author/isbn
    columns). ALWAYS run with dry_run=true first (the default), show the user the result
    (`imported`, `skipped`, `errors`, `warnings`, a preview of the first rows), and only then
    repeat with dry_run=false. Existing books are matched by barcode or title+author, so
    importing the same CSV twice changes nothing. Columns are recognised by name (title, author,
    isbn/isbn13, publisher, pages, rating, tags, shelf, date read ...); use `mapping` for others."""
    raw = csv_text.encode("utf-8")
    if len(raw) > MAX_CSV_BYTES:
        raise ActionableError(
            f"The CSV text is {len(raw):,} bytes; the limit is {MAX_CSV_BYTES:,}",
            next_step="split the file into several parts and import them one after another",
        )
    rt = runtime_of(ctx)
    flavour = None if source == "auto" else source
    parsed = parse_mapping(mapping) if mapping else None
    async with rt.session() as session:
        result = await transfer.import_csv(
            session,
            io.BytesIO(raw),
            ImportOptions(strategy, dry_run),
            flavour=flavour,
            mapping=parsed,
        )
    prefix = "DRY RUN (nothing changed): would import" if dry_run else "Imported"
    summary = f"{prefix} {result.imported}, skip {result.skipped}, update {result.updated}; "
    summary += f"{len(result.errors)} errors, {len(result.warnings)} warnings"
    if dry_run:
        summary += ". Repeat with dry_run=false to apply"
    return reply(summary, **_import_view(result))
