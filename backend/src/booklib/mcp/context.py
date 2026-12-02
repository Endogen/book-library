"""Access to the runtime from inside a tool, resource or prompt."""

from mcp.server.mcpserver import Context

from booklib.mcp.runtime import McpRuntime

__all__ = ["Context", "runtime_of"]


def runtime_of(ctx: Context) -> McpRuntime:
    """The application runtime (it is the server's lifespan state)."""
    return ctx.request_context.lifespan_context
