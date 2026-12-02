"""Seed ~60 demo books (covers, digital copies, price history) into a Codex database.

    cd backend && uv run python ../scripts/seed_demo.py [--database-url URL] [--force]

Uses the same service layer as the API, so the demo data goes through real validation,
cover processing and spine-colour derivation. Demo ISBNs have their check digit recomputed
so every barcode is valid even if a digit was mis-remembered.
"""

import argparse
import asyncio
import os
import random
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal

from demo_assets.catalog import DemoBook, build_catalog
from demo_assets.covers import make_cover
from demo_assets.documents import make_epub, make_markdown, make_pdf, make_txt
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.config import Settings, to_asyncpg_url
from booklib.db import make_engine, make_session_factory
from booklib.models import Book
from booklib.models.enums import Availability
from booklib.schemas.book import BookCreate
from booklib.services import books, files, images, isbn, price_history

DOCUMENTS = {
    "Alice's Adventures in Wonderland": ("alice-in-wonderland.txt", "txt"),
    "Frankenstein": ("frankenstein.md", "md"),
    "Dracula": ("dracula.pdf", "pdf"),
    "Pride and Prejudice": ("pride-and-prejudice.epub", "epub"),
    "The Picture of Dorian Gray": ("the-picture-of-dorian-gray.epub", "epub"),
}
PRICE_SOURCES = ("amazon", "abebooks", "ebay")
AVAILABILITIES = (Availability.in_stock, Availability.in_stock, Availability.used_only,
                  Availability.out_of_stock)  # fmt: skip


def valid_barcode(raw: str) -> str:
    try:
        return isbn.normalise_barcode(raw).code
    except isbn.InvalidBarcode:
        return isbn.with_check_digit(raw[:12])


def render_document(title: str, author: str, kind: str, index: int) -> bytes:
    if kind == "txt":
        return make_txt(title, author)
    if kind == "md":
        return make_markdown(title, author)
    if kind == "pdf":
        return make_pdf(title, author)
    return make_epub(title, author, identifier=f"urn:codex:demo:{index}")


async def create_demo_book(session: AsyncSession, item: DemoBook) -> Book:
    title, authors = item.fields["title"], item.fields["authors"]
    cover = await images.store_image(session, make_cover(title, authors, item.cover_seed))
    payload = BookCreate(
        **item.fields, barcode=valid_barcode(item.extras["isbn"]), cover_image_id=cover.id
    )
    book = await books.create_book(session, payload)
    stamp = datetime.combine(
        item.added_at, time(hour=random.Random(item.cover_seed).randint(8, 22)), UTC
    )
    await session.execute(
        update(Book).where(Book.id == book.id).values(created_at=stamp, updated_at=stamp)
    )
    await session.commit()
    return book


async def attach_documents(session: AsyncSession, created: dict[str, tuple[Book, int]]) -> int:
    count = 0
    for title, (filename, kind) in DOCUMENTS.items():
        book, index = created[title]
        data = render_document(title, book.authors[0], kind, index)
        await files.add_file(session, book.id, filename, data)
        count += 1
    return count


async def seed_price_history(session: AsyncSession, book: Book, index: int) -> None:
    rng = random.Random(index * 31 + 5)
    price = float(book.buy_price or Decimal(10)) * rng.uniform(0.9, 1.6)
    source = rng.choice(PRICE_SOURCES)
    now = datetime.now(UTC)
    for step in range(6, 0, -1):
        price *= rng.uniform(0.94, 1.07)
        await price_history.record_price(
            session,
            book.id,
            price=Decimal(f"{price:.2f}"),
            currency=book.buy_currency or "EUR",
            availability=rng.choice(AVAILABILITIES),
            source=source,
            url=f"https://example.com/{source}/{book.barcode}",
            checked_at=now - timedelta(days=step * 9 + rng.randint(0, 3)),
        )


async def book_count(session: AsyncSession) -> int:
    return await session.scalar(select(func.count()).select_from(Book)) or 0


async def seed(database_url: str, *, force: bool = False) -> int:
    """Insert the demo library. Returns the number of books created (0 if already populated)."""
    engine = make_engine(to_asyncpg_url(database_url))
    factory = make_session_factory(engine)
    try:
        async with factory() as session:
            if await book_count(session) and not force:
                print("Database already has books; use --force to add the demo set anyway.")
                return 0
            created: dict[str, tuple[Book, int]] = {}
            for index, item in enumerate(build_catalog()):
                book = await create_demo_book(session, item)
                created[book.title] = (book, index)
                if index % 4 == 1:
                    await seed_price_history(session, book, index)
            documents = await attach_documents(session, created)
            print(f"Seeded {len(created)} books with covers, {documents} digital copies.")
            return len(created)
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database-url", default=os.environ.get("BOOKLIB_DATABASE_URL"))
    parser.add_argument("--force", action="store_true", help="seed even if books already exist")
    args = parser.parse_args()
    asyncio.run(seed(args.database_url or Settings().database_url, force=args.force))


if __name__ == "__main__":
    main()
