"""MCP resources: read-only documents an agent (or its host) can load as context."""

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.exceptions import ResourceNotFoundError, ToolError

from booklib.errors import AppError
from booklib.mcp import overview, present, providers_view
from booklib.mcp.args import parse_book_id
from booklib.mcp.errors import from_app_error
from booklib.mcp.reply import compact_json
from booklib.mcp.runtime import McpRuntime
from booklib.services import books

JSON = "application/json"


class Resources:
    """Bound to the runtime so the resource functions need no request context."""

    def __init__(self, rt: McpRuntime) -> None:
        self._rt = rt

    async def summary(self) -> str:
        return compact_json(await overview.collection_overview(self._rt))

    async def catalog(self) -> str:
        return compact_json(overview.catalog_view())

    async def providers(self) -> str:
        return compact_json(await providers_view.provider_views(self._rt))

    async def book(self, id: str) -> str:
        try:
            book_id = parse_book_id(id)
            async with self._rt.session() as session:
                detail = await books.get_book_detail(session, book_id)
        except (AppError, ToolError) as error:
            friendly = from_app_error(error) if isinstance(error, AppError) else error
            raise ResourceNotFoundError(str(friendly)) from error
        return compact_json(present.full(detail, {"files", "price_history"}))


def register(server: MCPServer, rt: McpRuntime) -> None:
    resources = Resources(rt)
    server.resource(
        "codex://collection/summary",
        name="collection_summary",
        title="Collection summary",
        description="Totals, reading state, top authors/categories/tags and data-quality score",
        mime_type=JSON,
    )(resources.summary)
    server.resource(
        "codex://book/{id}",
        name="book",
        title="One book",
        description="The full record of one book (files and price history included)",
        mime_type=JSON,
    )(resources.book)
    server.resource(
        "codex://catalog/analytics",
        name="analytics_catalog",
        title="Analytics catalogue",
        description="Every measure, dimension and filter field analytics_query accepts",
        mime_type=JSON,
    )(resources.catalog)
    server.resource(
        "codex://providers",
        name="providers",
        title="Metadata providers",
        description="Which book-data providers are enabled, the default, and what is missing",
        mime_type=JSON,
    )(resources.providers)
