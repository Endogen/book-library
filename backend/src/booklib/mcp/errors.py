"""Turn service errors and bad arguments into messages an agent can act on."""

import functools
import logging
from collections.abc import Awaitable, Callable
from typing import Any

from mcp.server.mcpserver.exceptions import ToolError
from pydantic import ValidationError

from booklib.errors import AppError
from booklib.mcp.reply import ActionableError

logger = logging.getLogger("booklib.mcp")


QUERY_EXAMPLES = """\
Example 1 - books per category with average rating:
  {"measures": ["books", "avg_rating"], "dimensions": ["category"]}
Example 2 - pages read per month this year:
  {"measures": ["pages_read"], "dimensions": ["finished_at"], "time_grain": "month", "date_range": "ytd"}
Example 3 - unread books by Pratchett per language:
  {"measures": ["books"], "dimensions": ["language"], "book_filters": {"author": ["Terry Pratchett"], "read_status": ["unread"]}}
Example 4 - rare or signed books (filter tree):
  {"measures": ["books", "spent"], "filter": {"op": "or", "children": [{"field": "rarity", "op": "in", "value": ["rare", "very_rare", "legendary"]}, {"field": "signed", "op": "eq", "value": true}]}}"""  # noqa: E501

HINTS: dict[str, str] = {
    "book_not_found": "find valid ids with search_books (filter by title, author or barcode)",
    "barcode_exists": "the book is already in the collection: use get_book or update_book on it",
    "invalid_barcode": "send a valid ISBN-10, ISBN-13 or EAN-13 (digits, hyphens allowed)",
    "provider_not_found": "call list_providers for the valid provider keys",
    "provider_not_configured": "call list_providers to see which providers are enabled; "
    "the owner enables and configures them in Settings -> Providers",
    "unsupported_capability": "call list_providers and pick a provider with that capability",
    "no_barcode": "add a barcode with update_book first, or look the book up with lookup_text",
    "no_price_provider": "ask the owner to enable a price provider (Google Books, ISBNdb, "
    "Amazon) in Settings -> Providers; list_providers shows what is enabled",
    "query_timeout": "narrow the filter or date_range, or use fewer dimensions",
    "fetch_failed": "the remote URL could not be fetched; try again or use another source",
    "url_not_allowed": "only public http(s) URLs are fetched",
    "owner_only": "anonymous callers cannot use the owner's private data (spend, purchase "
    "dates, shop, location, loans, digital copies): drop those fields, or send an API token",
    "invalid_csv": "check the header row; GET /api/v1/import/csv/template shows the columns",
    "already_owned": "nothing was wished: the book is in the collection already (get_book "
    "with the existing book id); wish for another edition by leaving out its barcode",
    "already_wished": "nothing was added: change the existing wish with update_wishlist_item "
    "(priority, target_price, notes ...) using the existing wishlist item id",
    "wishlist_item_not_found": "call list_wishlist for the valid wishlist item ids",
}


def _issue_lines(details: dict[str, Any] | None) -> list[str]:
    errors = (details or {}).get("errors") or []
    return [
        f"{'.'.join(str(p) for p in err.get('loc', []))}: {err.get('message', '')}".lstrip(": ")
        for err in errors
    ]


def from_app_error(error: AppError) -> ActionableError:
    """Service error -> message with the server's explanation plus the next tool to call."""
    if error.code == "invalid_query":
        issues = "; ".join(_issue_lines(error.details)) or error.message
        return ActionableError(
            f"Invalid analytics query ({issues}).\n{QUERY_EXAMPLES}",
            next_step="fix the listed keys and retry; analytics_catalog lists every valid "
            "measure, dimension, filter field and operator",
        )
    problem = error.message
    lines = _issue_lines(error.details)
    if lines:
        problem += " (" + "; ".join(lines) + ")"
    details = error.details or {}
    if details.get("book_id"):
        problem += f" [existing book id: {details['book_id']}]"
    if details.get("item_id"):
        problem += f" [existing wishlist item id: {details['item_id']}]"
    hint = HINTS.get(error.code)
    return ActionableError(problem, next_step=hint)


def from_validation_error(error: ValidationError) -> ActionableError:
    """Pydantic rejected our own request model built from the tool arguments."""
    problems = [
        f"{'.'.join(str(p) for p in item['loc'])}: {item['msg']}".lstrip(": ")
        for item in error.errors()
    ]
    return ActionableError(
        "Invalid arguments (" + "; ".join(problems) + ")",
        next_step="correct the listed arguments and call the tool again",
    )


def translate(error: Exception) -> ToolError | None:
    """The agent-facing form of ``error``, or None when it is not one we know."""
    if isinstance(error, ToolError):
        return error
    if isinstance(error, AppError):
        return from_app_error(error)
    if isinstance(error, ValidationError):
        return from_validation_error(error)
    return None


def guarded[**P, R](fn: Callable[P, Awaitable[R]]) -> Callable[P, Awaitable[R]]:
    """Wrap a tool so service errors surface as actionable ``ToolError`` messages."""

    @functools.wraps(fn)
    async def wrapper(*args: P.args, **kwargs: P.kwargs) -> R:
        try:
            return await fn(*args, **kwargs)
        except Exception as error:
            friendly = translate(error)
            if friendly is None or friendly is error:
                raise
            raise friendly from error

    return wrapper
