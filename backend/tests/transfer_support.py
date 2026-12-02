"""Helpers shared by the export / import / CSV tests."""

import hashlib
import io
import json
import uuid
import zipfile
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

import httpx
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from booklib.models.enums import Availability
from booklib.services import price_history
from tests.helpers import PDF_BYTES, create_library, epub_bytes, jpeg_bytes, png_bytes

API = "/api/v1"
TXT_BYTES = b"Chapter one.\nIt was a dark and stormy night.\n"


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def open_archive(content: bytes) -> zipfile.ZipFile:
    return zipfile.ZipFile(io.BytesIO(content))


def book_lines(archive: zipfile.ZipFile) -> list[dict[str, Any]]:
    raw = archive.read("books.jsonl").decode()
    return [json.loads(line) for line in raw.splitlines() if line.strip()]


def manifest_of(archive: zipfile.ZipFile) -> dict[str, Any]:
    return json.loads(archive.read("manifest.json"))


def build_archive(
    books: list[dict[str, Any]] | None = None,
    *,
    manifest: dict[str, Any] | None = None,
    books_text: str | None = None,
    extra: dict[str, bytes] | None = None,
    compress: int = zipfile.ZIP_DEFLATED,
) -> bytes:
    """A hand-made .codex archive (manifest without integrity hashes unless given)."""
    lines = (
        books_text if books_text is not None else "".join(json.dumps(b) + "\n" for b in books or [])
    )
    head = {
        "format": "codex-library",
        "version": 1,
        "exported_at": "2026-01-01T00:00:00Z",
        "generator": "tests",
        "scope": "all",
        "counts": {"books": len(books or []), "images": 0, "files": 0},
        "include_files": True,
        "include_images": True,
        **(manifest or {}),
    }
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", compress) as archive:
        archive.writestr("manifest.json", json.dumps(head))
        archive.writestr("books.jsonl", lines)
        for name, data in (extra or {}).items():
            archive.writestr(name, data)
    return buffer.getvalue()


async def export_all(http: httpx.AsyncClient, **body: Any) -> bytes:
    response = await http.post(f"{API}/export", json=body)
    assert response.status_code == 200, response.text
    return response.content


async def import_archive(http: httpx.AsyncClient, content: bytes, **form: Any) -> httpx.Response:
    data = {
        key: str(value).lower() if isinstance(value, bool) else value for key, value in form.items()
    }
    return await http.post(f"{API}/import", files={"file": ("backup.codex", content)}, data=data)


async def import_ok(http: httpx.AsyncClient, content: bytes, **form: Any) -> dict[str, Any]:
    response = await import_archive(http, content, **form)
    assert response.status_code == 200, response.text
    return response.json()


async def wipe_library(engine: AsyncEngine) -> None:
    """Remove every book/image/file/price point (keeps the admin password and settings)."""
    async with engine.begin() as conn:
        for table in ("book_files", "price_history", "books", "images"):
            await conn.execute(text(f"DELETE FROM {table}"))


async def snapshot_library(http: httpx.AsyncClient) -> dict[str, Any]:
    """Everything observable through the API, keyed by book id, with binary content hashed."""
    page = (await http.get(f"{API}/books", params={"limit": 200, "sort": "added"})).json()
    result: dict[str, Any] = {}
    for item in page["items"]:
        book = (await http.get(f"{API}/books/{item['id']}")).json()
        result[book["id"]] = await _expand(http, book)
    return result


async def _expand(http: httpx.AsyncClient, book: dict[str, Any]) -> dict[str, Any]:
    expanded = {k: v for k, v in book.items() if k not in {"files", "price_history"}}
    for field in ("cover_image_id", "spine_image_id"):
        image_id = book[field]
        data = (await http.get(f"{API}/images/{image_id}")).content if image_id else None
        expanded[field] = sha256(data) if data else None
    history = (await http.get(f"{API}/books/{book['id']}/price-history")).json()
    expanded["price_history"] = [{k: v for k, v in p.items() if k != "id"} for p in history]
    expanded["files"] = [await _file_view(http, f) for f in book["files"]]
    return expanded


async def _file_view(http: httpx.AsyncClient, meta: dict[str, Any]) -> dict[str, Any]:
    content = (await http.get(f"{API}/files/{meta['id']}")).content
    keep = ("filename", "kind", "mime", "size_bytes", "sha256", "has_text")
    return {**{k: meta[k] for k in keep}, "content_sha256": sha256(content)}


def days_ago(days: int) -> datetime:
    return datetime.now(UTC).replace(microsecond=0) - timedelta(days=days)


async def build_rich_library(
    http: httpx.AsyncClient, session: AsyncSession
) -> dict[str, dict[str, Any]]:
    """The sample library plus covers (one shared), digital copies and price histories."""
    books = await create_library(http)
    red, blue = png_bytes((200, 30, 30)), jpeg_bytes((30, 30, 200))
    for title, image in (("The Hobbit", red), ("Dune", blue), ("Neuromancer", red)):
        response = await http.post(
            f"{API}/books/{books[title]['id']}/cover", files={"file": ("c.bin", image)}
        )
        assert response.status_code == 200, response.text
    attachments = {
        "The Hobbit": [("hobbit.pdf", PDF_BYTES), ("notes.txt", TXT_BYTES)],
        "Dune": [("dune.epub", epub_bytes())],
    }
    for title, files in attachments.items():
        for name, data in files:
            response = await http.post(
                f"{API}/books/{books[title]['id']}/files", files={"file": (name, data)}
            )
            assert response.status_code == 201, response.text
    await _record_prices(session, uuid.UUID(books["Dune"]["id"]))
    return books


async def _record_prices(session: AsyncSession, book_id: uuid.UUID) -> None:
    quotes = [("20.00", 30, "in_stock"), ("22.50", 10, "out_of_stock"), ("18.99", 2, "used_only")]
    for price, age, availability in quotes:
        await price_history.record_price(
            session,
            book_id,
            price=Decimal(price),
            currency="EUR",
            availability=Availability(availability),
            source="abebooks",
            url="https://example.org/dune",
            checked_at=days_ago(age),
        )
