"""Tool replies: one summary line plus a compact JSON payload, and errors an agent can act on."""

import json
from collections.abc import Iterable
from typing import Any

from mcp.server.mcpserver.exceptions import ToolError
from mcp_types import CallToolResult, TextContent
from pydantic_core import to_jsonable_python

JSON_SEPARATORS = (",", ":")


def compact(value: Any) -> Any:
    """JSON-ready copy of ``value`` without ``None`` entries (saves the agent's tokens)."""
    plain = to_jsonable_python(value)
    if isinstance(plain, dict):
        return {key: compact(item) for key, item in plain.items() if item is not None}
    if isinstance(plain, list):
        return [compact(item) for item in plain]
    return plain


def compact_json(value: Any) -> str:
    return json.dumps(compact(value), separators=JSON_SEPARATORS, ensure_ascii=False)


def reply(summary: str, **data: Any) -> CallToolResult:
    """Success: text = ``summary`` + compact JSON of ``data``; structured content = both."""
    payload = compact(data)
    text = f"{summary}\n{compact_json(payload)}" if payload else summary
    return CallToolResult(
        content=[TextContent(type="text", text=text)],
        structured_content={"summary": summary, **payload},
    )


class ActionableError(ToolError):
    """A tool failure that says what was wrong, what is valid, and what to call next."""

    def __init__(
        self, problem: str, *, valid: Iterable[str] | None = None, next_step: str | None = None
    ) -> None:
        parts = [problem.rstrip(".") + "."]
        if valid is not None:
            parts.append("Valid values: " + ", ".join(sorted(valid)) + ".")
        if next_step:
            parts.append("Next: " + next_step.rstrip(".") + ".")
        super().__init__(" ".join(parts))
