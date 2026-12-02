"""Duplicate and near-duplicate detection, on top of the data-quality rules (one rule set)."""

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import Book
from booklib.services.analytics import health


async def find(session: AsyncSession) -> dict[str, list[Any]]:
    rows = (
        await session.execute(select(Book.id, Book.title, Book.authors, Book.barcode, Book.isbn10))
    ).all()
    titles = {str(r.id): r.title for r in rows}
    same = health.probable_duplicates(
        [(str(r.id), r.title, r.authors[0] if r.authors else None) for r in rows]
    )
    barcoded = [
        health.BarcodeRow(str(r.id), r.barcode, r.isbn10, r.title) for r in rows if r.barcode
    ]
    names = list((await session.scalars(select(func.unnest(Book.authors)).distinct())).all())
    return {
        "same_title_and_author": [[{"id": i, "title": t} for i, t in group] for group in same],
        "near_identical_barcodes": [
            [{"id": i, "title": titles[i]} for i in group]
            for group in health.near_identical_barcodes(barcoded)
        ],
        "author_spellings": health.author_variants(names),
    }
