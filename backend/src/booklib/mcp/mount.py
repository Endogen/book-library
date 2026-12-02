"""Mount the MCP server into the FastAPI app at ``/mcp`` (streamable HTTP, stateless)."""

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from mcp.server.streamable_http_manager import StreamableHTTPSessionManager
from mcp.server.transport_security import TransportSecuritySettings
from starlette.routing import Route

from booklib.api import agent_docs
from booklib.mcp import downloads
from booklib.mcp.gate import McpGate
from booklib.mcp.runtime import McpRuntime
from booklib.mcp.server import build_server

MCP_PATHS = ("/mcp", "/mcp/")  # both spellings: clients differ, and a redirect would drop POSTs
# Requests carry an explicit bearer token (no ambient credentials), and the server is meant to be
# reachable under any hostname, so DNS-rebinding protection (a localhost-only default) is off.
OPEN_HOSTS = TransportSecuritySettings(enable_dns_rebinding_protection=False)


@asynccontextmanager
async def _in_own_task(manager: StreamableHTTPSessionManager) -> AsyncIterator[None]:
    """Run ``manager.run()`` (an anyio task group) inside one dedicated task.

    A task group must be entered and exited by the same task. ASGI servers do that for the
    lifespan, but hosts such as test fixtures may start and stop the lifespan from different
    tasks, which would crash on shutdown. Owning the group in its own task is safe for both.
    """
    started: asyncio.Future[None] = asyncio.get_running_loop().create_future()
    stop = asyncio.Event()

    async def run() -> None:
        try:
            async with manager.run():
                started.set_result(None)
                await stop.wait()
        except BaseException as error:
            if started.done():
                raise
            started.set_exception(error)

    task = asyncio.create_task(run())
    await started
    try:
        yield
    finally:
        stop.set()
        await task


def _compose_lifespan(app: FastAPI, manager: StreamableHTTPSessionManager) -> None:
    """Run the MCP session manager inside the application's own lifespan."""
    application = app.router.lifespan_context

    @asynccontextmanager
    async def lifespan(scope_app: FastAPI) -> AsyncIterator[None]:
        async with application(scope_app), _in_own_task(manager):
            yield

    app.router.lifespan_context = lifespan


def mount_mcp(app: FastAPI) -> None:
    """Expose the tools at ``/mcp`` and the signed export download under ``/api/v1``."""
    runtime = McpRuntime(app)
    server = build_server(runtime)
    server.streamable_http_app(
        streamable_http_path="/mcp",
        stateless_http=True,
        json_response=True,
        max_request_body_size=runtime.settings.mcp_max_request_kb * 1024,
        transport_security=OPEN_HOSTS,
    )
    gate = McpGate(runtime, server.session_manager.handle_request)
    app.router.routes.extend(Route(path, endpoint=gate) for path in MCP_PATHS)
    app.include_router(downloads.router, prefix="/api/v1")
    agent_docs.install(app)  # documented OpenAPI + GET /llms.txt
    app.state.mcp_server = server
    _compose_lifespan(app, server.session_manager)
