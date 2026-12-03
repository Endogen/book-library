"""MCP over stdio: ``python -m booklib.mcp_stdio`` (docs/MCP.md, "Claude Desktop").

Runs the same tools as the HTTP endpoint against the database in ``BOOKLIB_DATABASE_URL``, as a
local child process of the MCP client. stdio is a trusted transport (whoever starts the process
owns the data), so there is no bearer token and this entry point marks its caller as ``LOCAL``
explicitly (the library default for a message without an HTTP request is anonymous). If
``BOOKLIB_MCP_TOKEN`` is set it is checked once at start-up so a typo in a client's config fails
loudly instead of being silently ignored.

stdout belongs to the protocol: all logging goes to stderr.
"""

import asyncio
import logging
import sys

from booklib.config import Settings
from booklib.main import create_app
from booklib.mcp.caller import LOCAL
from booklib.mcp.runtime import McpRuntime
from booklib.mcp.server import build_server
from booklib.services import tokens

logger = logging.getLogger("booklib.mcp")


async def check_token(runtime: McpRuntime) -> None:
    """Exit with an explanation when ``BOOKLIB_MCP_TOKEN`` is set but not a live API token."""
    secret = runtime.settings.mcp_token
    if secret is None:
        return
    async with runtime.session() as session:
        if await tokens.authenticate_token(session, secret.get_secret_value()) is None:
            raise SystemExit(
                "BOOKLIB_MCP_TOKEN is not a live API token (unknown or revoked). Create one in "
                "the Codex web app under Settings -> API & MCP, or unset the variable: stdio "
                "does not need a token."
            )


async def serve(settings: Settings | None = None) -> None:
    app = create_app(settings or Settings())
    async with app.router.lifespan_context(app):
        runtime = McpRuntime(app, no_request_caller=LOCAL)  # the stdio user owns the database
        await check_token(runtime)
        await build_server(runtime).run_stdio_async()


def main() -> None:
    logging.basicConfig(stream=sys.stderr, level=logging.INFO, format="%(levelname)s %(message)s")
    asyncio.run(serve())


if __name__ == "__main__":
    main()
