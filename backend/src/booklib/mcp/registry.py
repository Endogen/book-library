"""Tool registration: ``@tool`` collects specs; ``build_server`` installs them on a server.

Every tool is a plain async function taking the SDK ``Context`` (the runtime is its lifespan
state). Annotations follow the MCP hints: ``readOnlyHint`` for tools that never write,
``destructiveHint`` only for tools that delete or overwrite, ``idempotentHint`` when repeating
a call with the same arguments changes nothing more, ``openWorldHint`` when a tool talks to
external services (metadata providers, remote URLs).
"""

from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Any

from mcp_types import ToolAnnotations

from booklib.mcp.errors import guarded


@dataclass(frozen=True)
class ToolSpec:
    name: str
    title: str
    description: str | None
    fn: Callable[..., Awaitable[Any]]
    annotations: ToolAnnotations
    requires_token: bool = False

    @property
    def needs_token(self) -> bool:
        """Anonymous callers (when the server allows them) may only use free, read-only tools."""
        return self.requires_token or not self.annotations.read_only_hint


TOOLS: dict[str, ToolSpec] = {}


def tool(
    title: str,
    *,
    read_only: bool = False,
    destructive: bool = False,
    idempotent: bool = False,
    open_world: bool = False,
    requires_token: bool = False,
    description: str | None = None,
    name: str | None = None,
) -> Callable[[Callable[..., Awaitable[Any]]], Callable[..., Awaitable[Any]]]:
    """Register ``fn`` as an MCP tool (verb_noun name = the function name)."""

    def decorator(fn: Callable[..., Awaitable[Any]]) -> Callable[..., Awaitable[Any]]:
        wrapped = guarded(fn)
        tool_name = name or fn.__name__
        annotations = ToolAnnotations(
            title=title,
            read_only_hint=read_only,
            destructive_hint=False if read_only else destructive,
            idempotent_hint=True if read_only else idempotent,
            open_world_hint=open_world,
        )
        TOOLS[tool_name] = ToolSpec(
            tool_name, title, description, wrapped, annotations, requires_token
        )
        return wrapped

    return decorator
