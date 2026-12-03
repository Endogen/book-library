"""HTTP helpers shared by binary endpoints: conditional requests, uploads, disposition."""

import asyncio
from collections.abc import AsyncIterator
from typing import IO
from urllib.parse import quote

from fastapi import UploadFile
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.errors import PayloadTooLarge
from booklib.exporting.export import ExportOptions, download_name
from booklib.providers.registry import ProviderRegistry
from booklib.services import transfer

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


async def _stream_and_close(source: IO[bytes]) -> AsyncIterator[bytes]:
    try:
        while chunk := await asyncio.to_thread(source.read, _CHUNK):
            yield chunk
    finally:
        source.close()


async def archive_response(
    factory: async_sessionmaker[AsyncSession], registry: ProviderRegistry, options: ExportOptions
) -> StreamingResponse:
    """The ``.codex`` archive of ``options`` as a download (shared by the owner's export routes
    and the signed MCP link)."""
    source = await transfer.export_archive(factory, registry, options)
    size = source.seek(0, 2)
    source.seek(0)
    headers = {
        "Content-Disposition": content_disposition(download_name(), attachment=True),
        "Content-Length": str(size),
        "Cache-Control": "no-store",
    }
    return StreamingResponse(
        _stream_and_close(source), media_type="application/zip", headers=headers
    )
