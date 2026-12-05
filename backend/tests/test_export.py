"""Export: one .codex ZIP, identical format for the whole collection and for selections."""

import json
import re
import zipfile
from datetime import UTC, datetime

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.helpers import create_book
from tests.transfer_support import (
    API,
    book_lines,
    build_rich_library,
    build_wishlist,
    export_all,
    import_archive,
    manifest_of,
    open_archive,
    sha256,
    wish_lines,
)

BOOK_FIELDS = {
    "id", "title", "subtitle", "authors", "barcode", "isbn10", "publisher", "published_date",
    "language", "page_count", "summary", "series_name", "series_index", "edition", "binding",
    "rarity", "rating", "cover_image", "spine_image", "spine_color", "dimensions", "tags",
    "categories", "condition", "buy_price", "buy_currency", "buy_date", "bought_at", "is_signed",
    "is_first_edition", "read_status", "started_date", "read_date", "location", "lent_to", "notes",
    "live_price", "live_currency", "live_availability", "live_source", "live_url",
    "live_checked_at", "metadata_source", "created_at", "updated_at", "price_history", "files",
    "review", "current_page", "readings", "loans", "quotes",
}  # fmt: skip
WISH_FIELDS = {
    "id", "title", "subtitle", "authors", "barcode", "isbn10", "publisher", "published_date",
    "language", "page_count", "summary", "series_name", "series_index", "categories", "binding",
    "cover_image", "metadata_source", "priority", "notes", "target_price", "target_currency",
    "list_price", "list_currency", "live_price", "live_currency", "live_availability",
    "live_source", "live_url", "live_checked_at", "created_at", "updated_at",
}  # fmt: skip


async def test_export_requires_login(anonymous: httpx.AsyncClient) -> None:
    assert (await anonymous.post(f"{API}/export", json={})).status_code == 401
    assert (await anonymous.get(f"{API}/export")).status_code == 401


async def test_whole_export_is_a_single_dated_download(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await build_rich_library(auth, session)
    response = await auth.post(f"{API}/export", json={})
    assert response.status_code == 200
    today = datetime.now(UTC).date().isoformat()
    disposition = response.headers["content-disposition"]
    assert disposition.startswith("attachment;")
    assert f'filename="codex-export-{today}.codex"' in disposition
    assert int(response.headers["content-length"]) == len(response.content)
    archive = open_archive(response.content).fp
    assert archive is not None and zipfile.is_zipfile(archive)


async def test_manifest_describes_the_archive(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await build_rich_library(auth, session)
    archive = open_archive(await export_all(auth))
    manifest = manifest_of(archive)
    assert manifest["format"] == "codex-library"
    assert manifest["version"] == 1
    assert manifest["scope"] == "all"
    assert manifest["include_files"] is True
    assert manifest["include_images"] is True
    assert manifest["counts"] == {"books": 7, "images": 2, "files": 3, "wishlist": 0}
    assert manifest["generator"].startswith("codex-backend/")
    assert datetime.fromisoformat(manifest["exported_at"]).tzinfo is not None
    for name, entry in manifest["entries"].items():
        data = archive.read(name)
        assert entry == {"sha256": sha256(data), "size": len(data)}, name
    listed = set(manifest["entries"]) | {"manifest.json"}
    assert listed == {info.filename for info in archive.infolist()}


async def test_books_jsonl_carries_every_field_with_refs(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    library = await build_rich_library(auth, session)
    archive = open_archive(await export_all(auth))
    records = {record["id"]: record for record in book_lines(archive)}
    assert set(records) == {book["id"] for book in library.values()}
    dune = records[library["Dune"]["id"]]
    assert set(dune) == BOOK_FIELDS
    assert dune["title"] == "Dune"
    assert dune["authors"] == ["Frank Herbert"]
    assert dune["tags"] == ["scifi"]
    assert re.fullmatch(r"images/[0-9a-f]{64}", dune["cover_image"])
    assert f"{dune['cover_image']}.jpg" in archive.namelist()
    assert len(dune["price_history"]) == 3
    assert dune["live_price"] == 18.99
    assert dune["live_availability"] == "used_only"
    (file_ref,) = dune["files"]
    assert file_ref["path"] == f"files/{dune['id']}/dune.epub"
    assert file_ref["kind"] == "epub"
    assert sha256(archive.read(file_ref["path"])) == file_ref["sha256"]


async def test_shared_cover_is_stored_once(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    library = await build_rich_library(auth, session)
    archive = open_archive(await export_all(auth))
    records = {record["id"]: record for record in book_lines(archive)}
    hobbit = records[library["The Hobbit"]["id"]]["cover_image"]
    neuromancer = records[library["Neuromancer"]["id"]]["cover_image"]
    assert hobbit == neuromancer
    assert sum(name.startswith("images/") for name in archive.namelist()) == 2


async def test_selection_export_has_the_same_format(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    library = await build_rich_library(auth, session)
    ids = [library["Dune"]["id"], library["The Hobbit"]["id"], library["Good Omens"]["id"]]
    whole = open_archive(await export_all(auth))
    selected = open_archive(await export_all(auth, ids=ids))
    manifest = manifest_of(selected)
    assert manifest["scope"] == "selection"
    assert manifest["counts"] == {"books": 3, "images": 2, "files": 3, "wishlist": 0}
    assert {r["id"] for r in book_lines(selected)} == set(ids)
    shared = [n for n in selected.namelist() if n.startswith(("images/", "files/"))]
    assert all(whole.read(name) == selected.read(name) for name in shared)
    assert set(manifest) == set(manifest_of(whole))
    assert "provider_settings.json" in whole.namelist()
    assert "provider_settings.json" not in selected.namelist()
    assert "settings.json" not in selected.namelist()
    whole_record = next(r for r in book_lines(whole) if r["id"] == ids[0])
    selected_record = next(r for r in book_lines(selected) if r["id"] == ids[0])
    assert whole_record == selected_record


async def test_whole_export_carries_the_wishlist_with_its_covers(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await build_rich_library(auth, session)
    wishes = await build_wishlist(auth, session)
    archive = open_archive(await export_all(auth))
    manifest = manifest_of(archive)
    assert manifest["counts"] == {"books": 7, "images": 3, "files": 3, "wishlist": 3}
    assert "wishlist.jsonl" in manifest["entries"]
    records = {record["id"]: record for record in wish_lines(archive)}
    assert set(records) == {item["id"] for item in wishes.values()}
    wanted = records[wishes["Children of Dune"]["id"]]
    assert set(wanted) == WISH_FIELDS
    assert (wanted["priority"], wanted["target_price"], wanted["notes"]) == (
        "high",
        30.0,
        "the first edition",
    )
    assert (wanted["live_price"], wanted["live_source"]) == (28.5, "abebooks")
    assert re.fullmatch(r"images/[0-9a-f]{64}", wanted["cover_image"])
    assert f"{wanted['cover_image']}.png" in archive.namelist()
    assert records[wishes["Middlemarch"]["id"]]["cover_image"] is None
    assert [r["title"] for r in wish_lines(archive)] == list(wishes)  # oldest first


async def test_selection_exports_and_image_less_exports_leave_wish_covers_out(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    library = await build_rich_library(auth, session)
    await build_wishlist(auth, session)
    selected = open_archive(await export_all(auth, ids=[library["Dune"]["id"]]))
    assert "wishlist.jsonl" not in selected.namelist()
    assert manifest_of(selected)["counts"]["wishlist"] == 0
    plain = open_archive(await export_all(auth, include_images=False))
    assert all(record["cover_image"] is None for record in wish_lines(plain))
    assert manifest_of(plain)["counts"]["wishlist"] == 3


async def test_get_export_with_ids_matches_post(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    library = await build_rich_library(auth, session)
    ids = [library["Dune"]["id"], library["Neuromancer"]["id"]]
    response = await auth.get(f"{API}/export", params={"ids": ",".join(ids)})
    assert response.status_code == 200
    assert {r["id"] for r in book_lines(open_archive(response.content))} == set(ids)
    whole = await auth.get(f"{API}/export")
    assert manifest_of(open_archive(whole.content))["counts"]["books"] == 7


@pytest.mark.parametrize("ids", ["", "not-a-uuid", "a,b"])
async def test_get_export_rejects_bad_ids(auth: httpx.AsyncClient, ids: str) -> None:
    response = await auth.get(f"{API}/export", params={"ids": ids})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


async def test_unknown_ids_are_reported(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Real")
    ghost = "00000000-0000-4000-8000-000000000001"
    response = await auth.post(f"{API}/export", json={"ids": [book["id"], ghost]})
    assert response.status_code == 404
    error = response.json()["error"]
    assert error["code"] == "book_not_found"
    assert error["details"]["missing_ids"] == [ghost]


async def test_post_export_rejects_unknown_fields_and_empty_selection(
    auth: httpx.AsyncClient,
) -> None:
    assert (await auth.post(f"{API}/export", json={"ids": []})).status_code == 422
    assert (await auth.post(f"{API}/export", json={"nonsense": 1})).status_code == 422


async def test_include_flags_drop_binary_entries(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await build_rich_library(auth, session)
    archive = open_archive(await export_all(auth, include_files=False, include_images=False))
    names = archive.namelist()
    assert not [n for n in names if n.startswith(("files/", "images/"))]
    manifest = manifest_of(archive)
    assert manifest["include_files"] is False
    assert manifest["include_images"] is False
    assert manifest["counts"] == {"books": 7, "images": 0, "files": 0, "wishlist": 0}
    assert all(r["files"] == [] and r["cover_image"] is None for r in book_lines(archive))


async def test_export_is_deterministic(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    await build_rich_library(auth, session)
    first = open_archive(await export_all(auth))
    second = open_archive(await export_all(auth))
    assert first.read("books.jsonl") == second.read("books.jsonl")
    assert first.namelist() == second.namelist()
    lines = first.read("books.jsonl").decode().splitlines()
    assert len(lines) == 7
    assert all(json.loads(line) for line in lines)
    ids = [json.loads(line)["id"] for line in lines]
    created = [json.loads(line)["created_at"] for line in lines]
    assert created == sorted(created)
    assert len(set(ids)) == 7


async def test_empty_library_exports_an_empty_archive(auth: httpx.AsyncClient) -> None:
    archive = open_archive(await export_all(auth))
    assert manifest_of(archive)["counts"] == {"books": 0, "images": 0, "files": 0, "wishlist": 0}
    assert archive.read("books.jsonl") == b""
    assert archive.read("wishlist.jsonl") == b""


async def test_pdf_and_epub_are_stored_not_recompressed(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await build_rich_library(auth, session)
    archive = open_archive(await export_all(auth))
    compression = {
        info.filename.rsplit(".", 1)[-1]: info.compress_type for info in archive.infolist()
    }
    assert compression["pdf"] == zipfile.ZIP_STORED
    assert compression["epub"] == zipfile.ZIP_STORED
    assert compression["txt"] == zipfile.ZIP_DEFLATED
    assert compression["jsonl"] == zipfile.ZIP_DEFLATED


async def test_same_filename_with_different_content_gets_distinct_entries(
    auth: httpx.AsyncClient,
) -> None:
    book = await create_book(auth, title="Two copies")
    for data in (b"first edition text", b"second edition text"):
        sent = await auth.post(f"{API}/books/{book['id']}/files", files={"file": ("README", data)})
        assert sent.status_code == 201
    await auth.post(
        f"{API}/books/{book['id']}/files", files={"file": ("Café Übersicht (2).txt", b"x")}
    )
    archive = open_archive(await export_all(auth))
    (record,) = book_lines(archive)
    paths = [f["path"] for f in record["files"]]
    assert len(paths) == len(set(paths)) == 3
    assert any(p.endswith("Café Übersicht (2).txt") for p in paths)
    for ref in record["files"]:
        assert sha256(archive.read(ref["path"])) == ref["sha256"]


async def test_a_stored_dot_dot_filename_still_exports_a_readable_archive(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="Odd name")
    await auth.post(f"{API}/books/{book['id']}/files", files={"file": ("a.txt", b"hello")})
    await session.execute(text("UPDATE book_files SET filename = '..'"))  # stored before the fix
    await session.commit()
    content = await export_all(auth)
    (record,) = book_lines(open_archive(content))
    assert record["files"][0]["path"] == f"files/{book['id']}/file"
    response = await import_archive(auth, content, dry_run="true")
    assert response.status_code == 200, response.text


async def test_corrupt_stored_file_aborts_the_export(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="Damaged")
    await auth.post(f"{API}/books/{book['id']}/files", files={"file": ("a.txt", b"hello")})
    await session.execute(text("UPDATE book_files SET sha256 = repeat('0', 64)"))
    await session.commit()
    response = await auth.post(f"{API}/export", json={})
    assert response.status_code == 500
    assert response.json()["error"]["code"] == "export_integrity_error"
