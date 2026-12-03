"""Spine colour derivation from cover images.

Rule: a book's ``spine_color`` follows its cover as long as it was never set by hand,
i.e. while it is empty or still equals the colour derived from the previous cover.
"""

import asyncio
import uuid
from typing import TYPE_CHECKING

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.services import colors, images

if TYPE_CHECKING:
    from booklib.models import Book


async def _color_of(session: AsyncSession, image_id: uuid.UUID | None) -> str | None:
    if image_id is None:
        return None
    data = await images.get_image_bytes(session, image_id)
    return await asyncio.to_thread(colors.dominant_color_hex, data)


async def derive_spine_color_on_create(session: AsyncSession, book: "Book") -> None:
    if book.spine_color is None:
        book.spine_color = await _color_of(session, book.cover_image_id)


async def derive_spine_color_on_cover_change(
    session: AsyncSession, book: "Book", previous_cover_id: uuid.UUID | None
) -> None:
    previous_derived = await _color_of(session, previous_cover_id)
    if book.spine_color is None or book.spine_color == previous_derived:
        book.spine_color = await _color_of(session, book.cover_image_id)
