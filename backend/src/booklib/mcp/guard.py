"""Server middleware around every MCP message: rate limit, write authorisation, call logging."""

import logging
import time
from collections.abc import Mapping
from typing import Any

from mcp.server.context import CallNext, HandlerResult, ServerRequestContext
from mcp.shared.exceptions import MCPError

from booklib.mcp.caller import Caller, caller_of
from booklib.mcp.ratelimit import RateLimiter
from booklib.mcp.registry import ToolSpec

logger = logging.getLogger("booklib.mcp")

AUTH_REQUIRED = -32001  # JSON-RPC server error: missing / unusable token
RATE_LIMITED = -32002

TOKEN_HELP = (
    "Create an API token in the Codex web app under Settings -> API & MCP, then send it as the "
    "HTTP header 'Authorization: Bearer <token>' (in your MCP client's server configuration)."
)


def _is_error(result: HandlerResult) -> bool:
    if isinstance(result, dict):
        return bool(result.get("isError") or result.get("is_error"))
    return bool(getattr(result, "is_error", False))


class ToolGuard:
    """``ServerMiddleware``: one instance per server; the limiter is shared by all requests."""

    def __init__(
        self, tools: Mapping[str, ToolSpec], limiter: RateLimiter, no_request_caller: Caller
    ) -> None:
        self._tools = tools
        self._limiter = limiter
        self._no_request_caller = no_request_caller

    async def __call__(
        self, ctx: ServerRequestContext[Any, Any], call_next: CallNext
    ) -> HandlerResult:
        caller = caller_of(ctx.request, self._no_request_caller)
        self._limit(caller)
        if ctx.method != "tools/call":
            return await call_next(ctx)
        name = str((ctx.params or {}).get("name", ""))
        self._authorise(name, caller)
        return await self._logged(name, caller, ctx, call_next)

    def _limit(self, caller: Caller) -> None:
        retry_after = self._limiter.hit(caller.rate_key)
        if retry_after is not None:
            raise MCPError(
                RATE_LIMITED,
                f"Rate limit exceeded for this token: retry in {retry_after} seconds "
                "(slow down, or batch work with batch_add_books_by_barcode / book_ids lists)",
                data={"retry_after_s": retry_after},
            )

    def _authorise(self, name: str, caller: Caller) -> None:
        spec = self._tools.get(name)
        if spec is not None and spec.needs_token and not caller.may_write:
            raise MCPError(
                AUTH_REQUIRED,
                f"The tool '{name}' changes data, spends the owner's quota or reads the owner's "
                f"private data, so it needs an API token. {TOKEN_HELP}",
            )

    async def _logged(
        self, name: str, caller: Caller, ctx: ServerRequestContext[Any, Any], call_next: CallNext
    ) -> HandlerResult:
        started = time.perf_counter()
        ok = False
        try:
            result = await call_next(ctx)
            ok = not _is_error(result)
            return result
        finally:
            millis = (time.perf_counter() - started) * 1000
            logger.info(
                "mcp.tool name=%s token=%s duration_ms=%.1f ok=%s",
                name,
                caller.label,
                millis,
                ok,
                extra={"tool": name, "token": caller.label, "duration_ms": millis, "ok": ok},
            )
