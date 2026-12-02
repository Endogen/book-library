"""HTTP helpers shared by binary endpoints: conditional requests, uploads, disposition."""

from urllib.parse import quote

from fastapi import UploadFile

from booklib.errors import PayloadTooLarge

_CHUNK = 1024 * 1024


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
    while chunk := await file.read(_CHUNK):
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
