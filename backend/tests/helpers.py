"""Shared test helpers (data builders, tiny valid binary fixtures)."""

import io
import zipfile
from typing import Any

import httpx
from PIL import Image


def ean13(prefix12: str) -> str:
    """Complete a 12-digit prefix with its EAN-13 check digit."""
    total = sum(int(d) * (3 if i % 2 else 1) for i, d in enumerate(prefix12))
    return prefix12 + str((10 - total % 10) % 10)


def png_bytes(
    color: tuple[int, int, int] = (200, 30, 30), size: tuple[int, int] = (40, 60)
) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="PNG")
    return buffer.getvalue()


def jpeg_bytes(
    color: tuple[int, int, int] = (30, 30, 200), size: tuple[int, int] = (40, 60)
) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, format="JPEG")
    return buffer.getvalue()


def epub_bytes() -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("mimetype", "application/epub+zip", compress_type=zipfile.ZIP_STORED)
        archive.writestr("META-INF/container.xml", "<container/>")
    return buffer.getvalue()


PDF_BYTES = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"

LIBRARY: list[dict[str, Any]] = [
    {
        "title": "The Hobbit",
        "authors": ["J.R.R. Tolkien"],
        "barcode": ean13("978026110221"),
        "published_date": "1937-09-21",
        "page_count": 310,
        "binding": "paperback",
        "rarity": "common",
        "rating": 4.5,
        "tags": ["fantasy", "classic"],
        "categories": ["Fiction"],
        "read_status": "read",
        "language": "en",
        "buy_price": 9.99,
        "summary": "Bilbo Baggins goes on an adventure with dwarves and a dragon.",
        "publisher": "Allen & Unwin",
    },
    {
        "title": "The Fellowship of the Ring",
        "authors": ["J.R.R. Tolkien"],
        "published_date": "1954",
        "page_count": 423,
        "binding": "hardcover",
        "rarity": "rare",
        "rating": 5,
        "tags": ["fantasy", "classic"],
        "categories": ["Fiction"],
        "read_status": "read",
        "language": "en",
        "buy_price": 150,
        "is_signed": True,
        "condition": "very_good",
        "publisher": "Allen & Unwin",
    },
    {
        "title": "Dune",
        "authors": ["Frank Herbert"],
        "published_date": "1965",
        "page_count": 612,
        "binding": "paperback",
        "rarity": "uncommon",
        "rating": 4,
        "tags": ["scifi"],
        "categories": ["Fiction"],
        "read_status": "reading",
        "language": "en",
        "buy_price": 20,
        "is_first_edition": True,
        "summary": "Politics and sandworms on the desert planet Arrakis.",
        "publisher": "Chilton",
    },
    {
        "title": "Neuromancer",
        "authors": ["William Gibson"],
        "published_date": "1984",
        "page_count": 271,
        "binding": "paperback",
        "rarity": "common",
        "rating": 3.5,
        "tags": ["scifi", "cyberpunk"],
        "categories": ["Fiction"],
        "read_status": "unread",
        "language": "en",
        "buy_price": 8,
        "publisher": "Ace",
    },
    {
        "title": "Die Verwandlung",
        "authors": ["Franz Kafka"],
        "published_date": "1915",
        "page_count": 70,
        "binding": "paperback",
        "rarity": "common",
        "rating": 4,
        "tags": ["classic"],
        "categories": ["Fiction"],
        "read_status": "read",
        "language": "de",
        "buy_price": 5,
        "publisher": "Reclam",
    },
    {
        "title": "A Brief History of Time",
        "authors": ["Stephen Hawking"],
        "published_date": "1988",
        "page_count": 212,
        "binding": "hardcover",
        "rarity": "rare",
        "rating": 4.5,
        "tags": ["science"],
        "categories": ["Non-fiction"],
        "read_status": "unread",
        "language": "en",
        "buy_price": 30,
        "publisher": "Bantam",
    },
    {
        "title": "Good Omens",
        "authors": ["Terry Pratchett", "Neil Gaiman"],
        "published_date": "1990",
        "page_count": 400,
        "binding": "ebook",
        "rarity": "legendary",
        "tags": ["humor"],
        "categories": ["Fiction"],
        "read_status": "abandoned",
        "language": "en",
        "publisher": "Gollancz",
    },
]


async def create_book(http: httpx.AsyncClient, **fields: Any) -> dict[str, Any]:
    fields.setdefault("title", "Untitled")
    response = await http.post("/api/v1/books", json=fields)
    assert response.status_code == 201, response.text
    return response.json()


async def create_library(http: httpx.AsyncClient) -> dict[str, dict[str, Any]]:
    """Create the sample library in order; returns books keyed by title."""
    return {book["title"]: await create_book(http, **book) for book in LIBRARY}
