import uuid
from collections.abc import AsyncIterator
from typing import Annotated

from fastapi import APIRouter, Header, Request, Response
from fastapi.responses import PlainTextResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.api.deps import AuthDep, SessionDep, SessionFactoryDep
from booklib.api.http import content_disposition, etag_matches
from booklib.schemas.book import BookFileMeta
from booklib.services import files
from booklib.services.http_range import parse_range

router = APIRouter(prefix="/files", tags=["files"])

CHUNK_BYTES = 1024 * 1024


async def _iter_slices(
    factory: async_sessionmaker[AsyncSession], file_id: uuid.UUID, start: int, end: int
) -> AsyncIterator[bytes]:
    """Stream bytes ``start..end`` (inclusive) in chunks, one short-lived session per chunk."""
    position = start
    while position <= end:
        length = min(CHUNK_BYTES, end - position + 1)
        async with factory() as session:
            yield await files.read_slice(session, file_id, position, length)
        position += length


def _base_headers(meta: BookFileMeta, attachment: bool) -> dict[str, str]:
    return {
        "Accept-Ranges": "bytes",
        "ETag": f'"{meta.sha256}"',
        "Cache-Control": "private, max-age=0, must-revalidate",
        "Content-Disposition": content_disposition(meta.filename, attachment=attachment),
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "sandbox",  # uploaded HTML must never run in our origin
    }


def _selected_range(
    meta: BookFileMeta, range_header: str | None, if_range: str | None
) -> tuple[int, int] | None:
    """``If-Range`` with a stale validator means: ignore Range and send everything."""
    if if_range is not None and if_range.strip() != f'"{meta.sha256}"':
        return None
    return parse_range(range_header, meta.size_bytes)


@router.head("/{file_id}", include_in_schema=False)
@router.get("/{file_id}")
async def stream_file(
    file_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    factory: SessionFactoryDep,
    download: bool = False,
    range_header: Annotated[str | None, Header(alias="range")] = None,
    if_none_match: Annotated[str | None, Header()] = None,
    if_range: Annotated[str | None, Header()] = None,
) -> Response:
    """Stream a digital copy. Supports ``Range: bytes=a-b`` (206), ETag/304 and HEAD."""
    meta = await files.get_file_meta(session, file_id)
    headers = _base_headers(meta, download)
    if etag_matches(if_none_match, headers["ETag"]):
        return Response(status_code=304, headers=headers)
    selected = _selected_range(meta, range_header, if_range)
    start, end = selected or (0, meta.size_bytes - 1)
    headers["Content-Length"] = str(max(0, end - start + 1))
    if selected:
        headers["Content-Range"] = f"bytes {start}-{end}/{meta.size_bytes}"
    status = 206 if selected else 200
    if request.method == "HEAD":
        return Response(status_code=status, headers=headers, media_type=meta.mime)
    body = _iter_slices(factory, file_id, start, end)
    return StreamingResponse(body, status_code=status, headers=headers, media_type=meta.mime)


@router.delete("/{file_id}", status_code=204, dependencies=[AuthDep])
async def delete_file(file_id: uuid.UUID, session: SessionDep) -> Response:
    await files.delete_file(session, file_id)
    return Response(status_code=204)


@router.get("/{file_id}/text", response_class=PlainTextResponse)
async def file_text(file_id: uuid.UUID, session: SessionDep) -> PlainTextResponse:
    """Extracted text of TXT/MD copies (for the reader's paginator)."""
    return PlainTextResponse(await files.get_text(session, file_id))
