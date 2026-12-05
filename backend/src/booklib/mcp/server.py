"""Assemble the MCP server: tools, resources, prompts, guard middleware."""

from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from mcp.server.mcpserver import MCPServer

from booklib import __version__
from booklib.mcp import prompts, resources
from booklib.mcp.guard import ToolGuard
from booklib.mcp.ratelimit import RateLimiter
from booklib.mcp.registry import TOOLS
from booklib.mcp.runtime import McpRuntime

INSTRUCTIONS = """\
Codex is the owner's personal book library (one owner, one collection). Typical first steps:
collection_overview (what is in it), search_books (find books), list_facets (exact tag, author
and category spellings). To add books: add_book_by_barcode for one ISBN or
batch_add_books_by_barcode for many; it never guesses (ambiguous or unknown codes come back with
instructions) and never adds a barcode twice. For numbers use analytics_query (see
analytics_catalog for keys; its description has examples), for what is notable get_insights, for
what needs fixing get_data_quality_report. Books the owner wants but does not own yet are on the
wishlist (list_wishlist, add_to_wishlist; mark_wishlist_item_bought once bought), which is
owner-only. Tools that change data need an API token; delete_book and remove_from_wishlist only
act with confirm=true, so show the user what would go first. Replies start with a one-line
summary followed by compact JSON."""


def load_tools() -> None:
    """Importing the tool modules registers them (import for side effects)."""
    from booklib.mcp.tools import (  # noqa: F401
        analytics,
        books,
        lookup,
        organise,
        records,
        transfer,
        wishlist,
    )


def tool_summaries() -> list[tuple[str, str]]:
    """``(name, first line of the description)`` per tool: the list ``/llms.txt`` shows."""
    load_tools()
    return [
        (spec.name, (spec.description or spec.title).strip().splitlines()[0])
        for spec in TOOLS.values()
    ]


def build_server(rt: McpRuntime) -> MCPServer:
    """A server whose tools reach the application through ``rt`` (HTTP mount and stdio)."""
    load_tools()

    @asynccontextmanager
    async def lifespan(_: MCPServer) -> AsyncIterator[McpRuntime]:
        yield rt

    guard = ToolGuard(TOOLS, RateLimiter(rt.settings.mcp_rate_limit_per_min), rt.no_request_caller)
    server = MCPServer(
        "codex",
        title="Codex book library",
        description="Search, catalogue, analyse and tidy a personal book collection",
        instructions=INSTRUCTIONS,
        version=__version__,
        lifespan=lifespan,
        middleware=[guard],
    )
    for spec in TOOLS.values():
        server.add_tool(
            spec.fn,
            name=spec.name,
            title=spec.title,
            description=spec.description,
            annotations=spec.annotations,
        )
    resources.register(server, rt)
    prompts.register(server)
    return server
