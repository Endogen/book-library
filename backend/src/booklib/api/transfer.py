"""Export / import endpoints (ARCHITECTURE.md section 5, format: docs/EXPORT_FORMAT.md)."""

import asyncio
from collections.abc import AsyncIterator
from typing import IO

from fastapi import APIRouter, Query
from fastapi.responses import StreamingResponse

from booklib.api.deps import AuthDep, ProviderRegistryDep, SessionFactoryDep
from booklib.api.http import content_disposition
from booklib.exporting.export import ExportOptions, download_name
from booklib.schemas.transfer import ExportRequest
from booklib.services import transfer

router = APIRouter(tags=["transfer"])

CHUNK_BYTES = 1024 * 1024


async def _stream_and_close(source: IO[bytes]) -> AsyncIterator[bytes]:
    try:
        while chunk := await asyncio.to_thread(source.read, CHUNK_BYTES):
            yield chunk
    finally:
        source.close()


async def _download(
    factory: SessionFactoryDep, registry: ProviderRegistryDep, options: ExportOptions
) -> StreamingResponse:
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


@router.post("/export", dependencies=[AuthDep], response_class=StreamingResponse)
async def export_post(
    body: ExportRequest, factory: SessionFactoryDep, registry: ProviderRegistryDep
) -> StreamingResponse:
    """Download the whole collection (no ``ids``) or a selection as one ``.codex`` file."""
    ids = tuple(dict.fromkeys(body.ids)) if body.ids else None
    options = ExportOptions(ids, body.include_files, body.include_images)
    return await _download(factory, registry, options)


@router.get("/export", dependencies=[AuthDep], response_class=StreamingResponse)
async def export_get(
    factory: SessionFactoryDep,
    registry: ProviderRegistryDep,
    ids: str | None = Query(default=None, description="Comma separated book ids"),
    include_files: bool = True,
    include_images: bool = True,
) -> StreamingResponse:
    """Convenience form of ``POST /export`` for small selections."""
    selected = transfer.parse_id_list(ids) if ids is not None else None
    return await _download(
        factory, registry, ExportOptions(selected, include_files, include_images)
    )
