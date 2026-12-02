"""RFC 9110 single-range parsing for ``Range: bytes=...`` headers."""

import re

from booklib.errors import RangeNotSatisfiable

_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")


def parse_range(header: str | None, size: int) -> tuple[int, int] | None:
    """Return inclusive ``(start, end)`` or None to serve the whole representation.

    Multiple ranges and malformed headers are ignored (full response, as the RFC allows);
    a syntactically valid but unsatisfiable range raises ``RangeNotSatisfiable``.
    """
    match = _RANGE.match(header.strip()) if header else None
    if match is None:
        return None
    first, last = match.groups()
    if not first and not last:
        return None
    if not first:  # suffix: last N bytes
        suffix = int(last)
        if suffix == 0 or size == 0:
            raise _unsatisfiable(size)
        return max(0, size - suffix), size - 1
    start = int(first)
    end = min(int(last), size - 1) if last else size - 1
    if start >= size or end < start:
        raise _unsatisfiable(size)
    return start, end


def _unsatisfiable(size: int) -> RangeNotSatisfiable:
    return RangeNotSatisfiable(
        "Requested range not satisfiable",
        details={"size": size},
        headers={"Content-Range": f"bytes */{size}"},
    )
