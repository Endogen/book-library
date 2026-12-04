import asyncio
import uuid
from typing import Annotated

from fastapi import APIRouter, Header, Query, Request, Response, UploadFile
from pydantic import BaseModel

from booklib.api.deps import AuthDep, SessionDep, SettingsDep
from booklib.api.http import etag_matches, read_upload
from booklib.services import images
from booklib.services.thumbnail_cache import ThumbnailCache

router = APIRouter(prefix="/images", tags=["images"])

IMMUTABLE = "public, max-age=31536000, immutable"


class ImageOut(BaseModel):
    id: uuid.UUID
    width: int
    height: int


@router.post("", response_model=ImageOut, status_code=201, dependencies=[AuthDep])
async def upload_image(file: UploadFile, session: SessionDep, settings: SettingsDep) -> ImageOut:
    """Upload an image (used by the add-book wizard before the book exists)."""
    data = await read_upload(file, settings.max_upload_bytes)
    meta = await images.store_image(session, data)
    return ImageOut(id=meta.id, width=meta.width, height=meta.height)


async def _thumbnail(
    cache: ThumbnailCache, session: SessionDep, meta: images.ImageMeta, width: int
) -> tuple[bytes, str]:
    key = (meta.sha256, width)
    cached = cache.get(key)
    if cached is not None:
        return cached
    source = await images.get_image_bytes(session, meta.id)
    data, mime = await asyncio.to_thread(images.make_thumbnail, source, width)
    cache.put(key, data, mime)
    return data, mime


@router.get("/{image_id}")
async def get_image(
    image_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    width: Annotated[
        int | None,
        Query(
            alias="w",
            ge=images.MIN_THUMBNAIL,
            le=images.MAX_DIMENSION,
            description="Thumbnail width in px",
        ),
    ] = None,
    if_none_match: Annotated[str | None, Header()] = None,
) -> Response:
    """Serve an image with immutable caching + ETag; ``?w=`` returns a cached thumbnail."""
    meta = await images.get_image_meta(session, image_id)
    thumb = width if width is not None and width < meta.width else None
    etag = f'"{meta.sha256}-w{thumb}"' if thumb is not None else f'"{meta.sha256}"'
    headers = {"ETag": etag, "Cache-Control": IMMUTABLE}
    if etag_matches(if_none_match, etag):
        return Response(status_code=304, headers=headers)
    if thumb is not None:
        data, mime = await _thumbnail(request.app.state.thumbnail_cache, session, meta, thumb)
    else:
        data, mime = await images.get_image_bytes(session, image_id), meta.mime
    return Response(data, media_type=mime, headers=headers)
