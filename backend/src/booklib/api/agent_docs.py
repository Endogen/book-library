"""What agents read first: the documented OpenAPI schema and ``GET /llms.txt``.

``/llms.txt`` is a short plain-text map (llmstxt.org style) of the whole surface: how to
authenticate, the MCP tools / resources / prompts, every REST route, the analytics query language
and the error format. REST and MCP sections are generated from the live application, so the file
cannot drift from the code. It contains no data and is public.

The MCP tool list is handed in by ``create_app`` (``install(app, tools)``) as plain
``(name, summary)`` pairs, so the REST layer never imports the MCP package.
"""

from collections import defaultdict
from collections.abc import Iterable
from typing import Any

from fastapi import APIRouter, FastAPI, Request
from fastapi.responses import PlainTextResponse

from booklib.api import openapi_overlay

router = APIRouter()
MAX_LINE = 120

INTRO = """\
# Codex

> Codex is a single-owner personal book library: a catalogue (with covers, digital copies and
> price history), analytics over it, and metadata lookup by ISBN. It has a REST API and an MCP
> server; both are backed by the same services and the same database.
"""

AUTH = """\
## Authentication

- REST and MCP use an API token: `Authorization: Bearer cdx_...`. Create one in the web app under
  Settings -> API & MCP (it is shown once). Revoked tokens stop working immediately.
- REST: reads (books, facets, analytics, settings, provider list) are public, but a caller without
  cookie or token is a visitor: purchase data, notes, location, loans and files are redacted, and
  analytics on spend, purchase date, shop, location, loans or digital copies answer 403
  `owner_only` (the catalog flags those entries `owner_only`). Everything that writes, uploads,
  exports, spends provider quota or serves digital copies needs the web session cookie
  (`POST /api/v1/auth/login`) or an API token. A token is accepted on every route that needs auth
  except `/tokens`, which needs the cookie session (403 `session_required`).
- MCP over HTTP: `{base}/mcp` (streamable HTTP, stateless). With `BOOKLIB_MCP_REQUIRE_TOKEN=true`
  (default) every call needs a token; when false, free read-only tools work anonymously, as a
  visitor (same redaction and `owner_only` errors as REST). Tools that write, delete, export or
  spend provider quota always need a token.
- MCP over stdio (local): `python -m booklib.mcp_stdio` with `BOOKLIB_DATABASE_URL` set.
- Always public: `GET /api/v1/health`, `GET /llms.txt` and the OpenAPI docs. Barcode and text
  lookups (`/lookup/barcode/*`, `/lookup/text`) are owner-only: they spend provider quota.
"""

QUERY_LANGUAGE = """\
## Analytics query language

`POST /api/v1/analytics/query` and the MCP tool `analytics_query` take the same body:

- `measures`: what to compute (`books`, `pages`, `avg_rating`, `spent`, `live_value` ...)
- `dimensions` (max 3): what to group by (`author`, `category`, `tag`, `language`,
  `published_decade`, `read_status`, `added_at`, `finished_at` ...)
- `book_filters`: the same parameters as `GET /books` (`author`, `tag`, `read_status` ...)
- `filter`: `{"op": "and|or", "children": [{"field", "op", "value"} | nested group]}`; operators
  `eq neq in nin gt gte lt lte between contains is_null not_null`
- time: `date_range` (`last_30d last_90d last_12m ytd all` or `{"from","to"}`), `date_field`,
  `time_grain` (`day week month quarter year`), `compare` (`previous_period previous_year`)
- `sort`, `limit` (default 100, max 1000), `bucket_overrides`, `gap_fill`

Unknown keys are rejected with the valid ones. `GET /api/v1/analytics/catalog` (MCP
`analytics_catalog`) lists every key. Example, unread Pratchett books per decade:

    {"measures": ["books"], "dimensions": ["published_decade"],
     "book_filters": {"author": ["Terry Pratchett"], "read_status": ["unread"]}}
"""

ERRORS = """\
## Errors

REST errors are `{"error": {"code": "book_not_found", "message": "...", "details": {...}}}` with
the usual status codes (401 unauthenticated, 404, 409 conflict such as `barcode_exists` with the
existing `book_id`, 422 validation, 429 throttled with `Retry-After`). MCP tool errors are plain
sentences that say what was wrong and which tool to call next; auth problems are JSON-RPC errors
(-32001 token missing or rejected, -32002 rate limited).
"""

RESOURCES = """\
## MCP resources and prompts

- `codex://collection/summary`, `codex://book/{id}`, `codex://catalog/analytics`, `codex://providers`
- prompts: `catalogue_new_books`, `reading_recommendations`, `collection_audit`, `valuation_report`
"""


def _clip(text: str) -> str:
    return text if len(text) <= MAX_LINE else text[: MAX_LINE - 3].rstrip() + "..."


def tool_lines(tools: Iterable[tuple[str, str]]) -> list[str]:
    """One line per MCP tool: its name and its one-line summary."""
    return [f"- `{name}`: {_clip(summary)}" for name, summary in tools]


def rest_lines(spec: dict[str, Any]) -> list[str]:
    """Routes grouped by tag, one line each: ``METHOD path - summary``."""
    groups: dict[str, list[str]] = defaultdict(list)
    for path, operations in spec["paths"].items():
        for method, operation in operations.items():
            groups[operation["tags"][0]].append(
                f"- `{method.upper()} {path}`: {operation['summary']}"
            )
    tags = [tag["name"] for tag in spec.get("tags", []) if tag["name"] in groups]
    return [line for tag in tags for line in (f"### {tag}", *groups[tag])]


def build_llms_txt(spec: dict[str, Any], base_url: str, tools: Iterable[tuple[str, str]]) -> str:
    sections = [
        INTRO,
        f"Base URL: {base_url}\nInteractive REST docs: {base_url}/api/docs\n"
        f"OpenAPI schema: {base_url}/api/openapi.json\nMCP guide: docs/MCP.md in the repository\n",
        AUTH.replace("{base}", base_url),
        "## MCP tools\n\n" + "\n".join(tool_lines(tools)) + "\n",
        RESOURCES,
        QUERY_LANGUAGE,
        "## REST API (all under /api/v1)\n\n" + "\n".join(rest_lines(spec)) + "\n",
        ERRORS,
    ]
    return "\n".join(sections)


@router.get(
    "/llms.txt",
    response_class=PlainTextResponse,
    include_in_schema=False,
    summary="Machine-readable map of the API and MCP server",
)
async def llms_txt(request: Request) -> PlainTextResponse:
    spec = request.app.openapi()
    base = (request.app.state.settings.public_url or str(request.base_url)).rstrip("/")
    text = build_llms_txt(spec, base, request.app.state.llms_tools)
    return PlainTextResponse(text, media_type="text/plain; charset=utf-8")


def install(app: FastAPI, tools: Iterable[tuple[str, str]]) -> None:
    """Document the schema (overlay) and serve ``/llms.txt``; ``tools`` is one
    ``(name, one-line summary)`` pair per MCP tool."""
    generated = app.openapi

    def documented() -> dict[str, Any]:
        return openapi_overlay.apply(generated())

    # FastAPI's documented way to customise the schema is replacing the method.
    app.openapi = documented  # type: ignore[method-assign]
    app.state.llms_tools = tuple(tools)
    app.include_router(router)
