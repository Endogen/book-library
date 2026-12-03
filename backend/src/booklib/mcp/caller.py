"""Who is calling: an API token (HTTP), the local user (stdio / in-process), or nobody."""

import uuid
from dataclasses import dataclass
from typing import Any, Literal

CALLER_KEY = "codex.mcp.caller"  # ASGI scope key the HTTP gate fills in
BASE_URL_KEY = "codex.mcp.base_url"


@dataclass(frozen=True)
class Caller:
    kind: Literal["token", "local", "anonymous"]
    token_id: uuid.UUID | None = None

    @property
    def may_write(self) -> bool:
        """Writes and destructive tools always need a token (or the trusted local transport)."""
        return self.kind != "anonymous"

    @property
    def is_owner(self) -> bool:
        """Token holders and the local user are the owner; anonymous callers are visitors."""
        return self.kind != "anonymous"

    @property
    def label(self) -> str:
        """Safe to log: the token id, never the token."""
        return str(self.token_id) if self.token_id else self.kind

    @property
    def rate_key(self) -> str:
        return self.label


ANONYMOUS = Caller("anonymous")
LOCAL = Caller("local")


def caller_of(request: Any | None, fallback: Caller = ANONYMOUS) -> Caller:
    """``request`` is the HTTP request the transport attached to the message. Without one the
    caller is ``fallback``, which fails closed (anonymous): only the stdio entry point, whose
    user already owns the database, passes ``LOCAL`` (``McpRuntime.no_request_caller``)."""
    if request is None:
        return fallback
    return request.scope.get(CALLER_KEY, ANONYMOUS)
