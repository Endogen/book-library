"""HTTP helpers shared by binary endpoints: conditional requests, ranges, uploads, disposition."""

import re
from urllib.parse import quote

from fastapi import UploadFile

from booklib.errors import PayloadTooLarge, RangeNotSatisfiable

CHUNK = 1024 * 1024
_RANGE = re.compile(r"^bytes=(\d*)-(\d*)$")


def etag_matches(if_none_match: str | None, etag: str) -> bool:
    """Weak/strong comparison of an ``If-None-Match`` header against our strong ETag."""
    if not if_none_match:
        return False
    candidates = [part.strip().removeprefix("W/") for part in if_none_match.split(",")]
    return "*" in candidates or etag in candidates


async def read_upload(file: UploadFile, max_bytes: int) -> bytes:
    """Read an upload fully, refusing anything above ``max_bytes`` (BOOKLIB_MAX_UPLOAD_MB)."""
    chunks: list[bytes] = []
    total = 0
    while chunk := await file.read(CHUNK):
        total += len(chunk)
        if total > max_bytes:
            raise PayloadTooLarge(
                f"Upload exceeds the limit of {max_bytes // (1024 * 1024)} MB",
                details={"max_bytes": max_bytes},
            )
        chunks.append(chunk)
    return b"".join(chunks)


def content_disposition(filename: str, *, attachment: bool) -> str:
    disposition = "attachment" if attachment else "inline"
    ascii_name = filename.encode("ascii", "replace").decode().replace('"', "'").replace("?", "_")
    return f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{quote(filename)}"


def parse_range(header: str | None, size: int) -> tuple[int, int] | None:
    """RFC 9110 single ``Range: bytes=...``: inclusive ``(start, end)``, or None to serve the
    whole representation.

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
