"""Image ingestion (sniff, orient, downscale, dedupe by sha256) and thumbnails."""

import asyncio
import hashlib
import io
import uuid
from dataclasses import dataclass

from PIL import Image as PilImage
from PIL import ImageOps, UnidentifiedImageError
from sqlalchemy import ColumnElement, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError, ValidationFailed
from booklib.models import Image

MAX_DIMENSION = 1600
MIN_THUMBNAIL = 16
_FORMAT_MIME = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
    "GIF": "image/gif",
}
_ORIENTATION_TAG = 0x0112


@dataclass(frozen=True)
class ProcessedImage:
    data: bytes
    mime: str
    width: int
    height: int


@dataclass(frozen=True)
class ImageMeta:
    id: uuid.UUID
    sha256: str
    mime: str
    width: int
    height: int


def _unsupported(reason: str) -> ValidationFailed:
    return ValidationFailed(
        f"Unsupported image: {reason}. Allowed: JPEG, PNG, WEBP, GIF.", code="unsupported_image"
    )


def _open(data: bytes) -> PilImage.Image:
    try:
        image = PilImage.open(io.BytesIO(data))
        image.load()
    except (UnidentifiedImageError, OSError, PilImage.DecompressionBombError) as error:
        raise _unsupported("the file is not a readable image") from error
    if image.format not in _FORMAT_MIME:
        raise _unsupported(f"format {image.format}")
    return image


def _encode(image: PilImage.Image, fmt: str) -> bytes:
    buffer = io.BytesIO()
    if fmt == "JPEG":
        image.convert("RGB").save(buffer, format="JPEG", quality=88, optimize=True)
    elif fmt == "WEBP":
        image.save(buffer, format="WEBP", quality=88)
    else:
        image.save(buffer, format="PNG", optimize=True)
    return buffer.getvalue()


def _output_format(source_format: str) -> str:
    return "PNG" if source_format == "GIF" else source_format  # GIF re-encodes as PNG


def _needs_rewrite(image: PilImage.Image) -> bool:
    oversized = max(image.size) > MAX_DIMENSION
    rotated = image.getexif().get(_ORIENTATION_TAG, 1) != 1
    return oversized or rotated


def process_image(data: bytes) -> ProcessedImage:
    """Validate and normalise an uploaded image. Untouched bytes are kept when possible."""
    image = _open(data)
    source_format = str(image.format)
    if not _needs_rewrite(image):
        return ProcessedImage(data, _FORMAT_MIME[source_format], *image.size)
    oriented = ImageOps.exif_transpose(image)
    oriented.thumbnail((MAX_DIMENSION, MAX_DIMENSION), PilImage.Resampling.LANCZOS)
    fmt = _output_format(source_format)
    return ProcessedImage(_encode(oriented, fmt), _FORMAT_MIME[fmt], *oriented.size)


def make_thumbnail(data: bytes, width: int) -> tuple[bytes, str]:
    """Resize to ``width`` px wide (never upscales). Returns (bytes, mime)."""
    image = _open(data)
    fmt = _output_format(str(image.format))
    scale = width / image.width
    resized = image.resize(
        (width, max(1, round(image.height * scale))), PilImage.Resampling.LANCZOS
    )
    return _encode(resized, fmt), _FORMAT_MIME[fmt]


async def store_image(session: AsyncSession, data: bytes) -> ImageMeta:
    """Persist an uploaded image (deduplicated by the sha256 of the processed bytes)."""
    processed = await asyncio.to_thread(process_image, data)  # CPU-bound: keep the loop free
    sha256 = hashlib.sha256(processed.data).hexdigest()
    statement = (
        insert(Image)
        .values(
            sha256=sha256,
            mime=processed.mime,
            width=processed.width,
            height=processed.height,
            data=processed.data,
        )
        # Known bytes: restart the orphan-cleanup grace period, the caller is about to attach it.
        .on_conflict_do_update(index_elements=["sha256"], set_={"created_at": func.now()})
    )
    await session.execute(statement)
    await session.commit()
    return await _meta_by(session, Image.sha256 == sha256)


async def _meta_by(session: AsyncSession, clause: ColumnElement[bool]) -> ImageMeta:
    row = (
        await session.execute(
            select(Image.id, Image.sha256, Image.mime, Image.width, Image.height).where(clause)
        )
    ).first()
    if row is None:
        raise NotFoundError("Image not found", code="image_not_found")
    return ImageMeta(*row)


async def get_image_meta(session: AsyncSession, image_id: uuid.UUID) -> ImageMeta:
    return await _meta_by(session, Image.id == image_id)


async def get_image_bytes(session: AsyncSession, image_id: uuid.UUID) -> bytes:
    data = await session.scalar(select(Image.data).where(Image.id == image_id))
    if data is None:
        raise NotFoundError("Image not found", code="image_not_found")
    return data
