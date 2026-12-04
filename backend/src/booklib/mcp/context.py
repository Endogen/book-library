"""Access to the runtime from inside a tool, resource or prompt."""

from mcp.server.mcpserver import Context

from booklib.mcp.caller import Caller, caller_of
from booklib.mcp.runtime import McpRuntime
from booklib.services.viewer import OWNER, VISITOR, Viewer

__all__ = ["Context", "caller_for", "runtime_of", "viewer_for"]


def runtime_of(ctx: Context) -> McpRuntime:
    """The application runtime (it is the server's lifespan state)."""
    runtime = ctx.request_context.lifespan_context  # a bare `Context` types it as a dict
    assert isinstance(runtime, McpRuntime)
    return runtime


def caller_for(ctx: Context) -> Caller:
    return caller_of(ctx.request_context.request, runtime_of(ctx).no_request_caller)


def viewer_for(ctx: Context) -> Viewer:
    """The owner (token or local user) or an anonymous visitor (private data redacted)."""
    return OWNER if caller_for(ctx).is_owner else VISITOR
