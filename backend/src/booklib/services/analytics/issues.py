"""Agent-friendly validation problems of an analytics query (listed with the valid keys)."""

import re
from collections.abc import Iterable
from difflib import get_close_matches

from booklib.errors import ValidationFailed

SAMPLE_LIMIT = 40


def _loc(path: str) -> list[str | int]:
    """``filter.children[1].field`` -> ``["filter", "children", 1, "field"]`` (like Pydantic)."""
    parts = re.findall(r"[^.\[\]]+", path)
    return [int(part) if part.isdigit() else part for part in parts]


class QueryIssue(Exception):
    """One problem with a query; ``path`` is relative until a validator prefixes it."""

    def __init__(
        self,
        message: str,
        *,
        path: str = "",
        valid: Iterable[str] | None = None,
        suggestion: str | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.path = path
        self.valid = sorted(valid) if valid is not None else None
        self.suggestion = suggestion

    def at(self, prefix: str) -> "QueryIssue":
        joined = f"{prefix}.{self.path}" if self.path else prefix
        return QueryIssue(self.message, path=joined, valid=self.valid, suggestion=self.suggestion)

    def as_dict(self) -> dict[str, object]:
        data: dict[str, object] = {
            "loc": _loc(self.path),
            "message": self.message,
        }
        data["type"] = "catalog"
        if self.valid is not None:
            data["valid"] = self.valid
        if self.suggestion:
            data["suggestion"] = self.suggestion
        return data


def unknown_key(kind: str, key: str, valid: Iterable[str], *, path: str = "") -> QueryIssue:
    options = sorted(valid)
    close = get_close_matches(key, options, n=1, cutoff=0.6)
    hint = f"; did you mean '{close[0]}'?" if close else ""
    shown = ", ".join(options[:SAMPLE_LIMIT]) + (" ..." if len(options) > SAMPLE_LIMIT else "")
    message = f"unknown {kind} '{key}'{hint} valid {kind}s: {shown}"
    return QueryIssue(message, path=path, valid=options, suggestion=close[0] if close else None)


def raise_if_any(issues: list[QueryIssue]) -> None:
    """Raise one 422 carrying every issue (code ``invalid_query``)."""
    if not issues:
        return
    first = issues[0].message
    extra = (
        f" (+{len(issues) - 1} more problem{'s' if len(issues) > 2 else ''})"
        if len(issues) > 1
        else ""
    )
    raise ValidationFailed(
        f"Invalid analytics query: {first}{extra}",
        code="invalid_query",
        details={"errors": [issue.as_dict() for issue in issues]},
    )
