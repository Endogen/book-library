"""Digital copies: upload/classify, listing, deletion and Range streaming."""

import hashlib
import io
import os
import zipfile
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import ADMIN_PASSWORD, running_client
from tests.helpers import PDF_BYTES, create_book, epub_bytes

API = "/api/v1"
TEXT = b"Chapter one.\nIt was a dark and stormy night.\n"


async def upload(http: httpx.AsyncClient, book_id: str, name: str, data: bytes) -> httpx.Response:
    return await http.post(f"{API}/books/{book_id}/files", files={"file": (name, data)})


@pytest.fixture
async def book(auth: httpx.AsyncClient) -> dict[str, Any]:
    return await create_book(auth, title="With files")


async def test_upload_requires_login(anonymous: httpx.AsyncClient, book: dict[str, Any]) -> None:
    assert (await upload(anonymous, book["id"], "a.txt", TEXT)).status_code == 401
    some = "00000000-0000-0000-0000-000000000000"
    assert (await anonymous.delete(f"{API}/files/{some}")).status_code == 401


async def test_text_upload_stores_metadata_and_text_content(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    response = await upload(auth, book["id"], "story.txt", TEXT)
    assert response.status_code == 201
    meta = response.json()
    assert meta["kind"] == "txt"
    assert meta["filename"] == "story.txt"
    assert meta["mime"].startswith("text/plain")
    assert meta["size_bytes"] == len(TEXT)
    assert meta["sha256"] == hashlib.sha256(TEXT).hexdigest()
    assert meta["has_text"] is True
    assert meta["book_id"] == book["id"]

    streamed = await auth.get(f"{API}/files/{meta['id']}")
    assert streamed.status_code == 200
    assert streamed.content == TEXT
    text_body = await auth.get(f"{API}/files/{meta['id']}/text")
    assert text_body.text == TEXT.decode()
    assert text_body.headers["content-type"].startswith("text/plain")


async def test_text_decoding_handles_bom_and_legacy_encodings(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    bom = (await upload(auth, book["id"], "bom.md", b"\xef\xbb\xbf# Title\n")).json()
    assert (await auth.get(f"{API}/files/{bom['id']}/text")).text == "# Title\n"
    legacy = (await upload(auth, book["id"], "old.txt", "Café".encode("cp1252"))).json()
    assert (await auth.get(f"{API}/files/{legacy['id']}/text")).text == "Café"


@pytest.mark.parametrize(
    ("name", "data", "kind", "mime"),
    [
        ("book.pdf", PDF_BYTES, "pdf", "application/pdf"),
        ("book.epub", epub_bytes(), "epub", "application/epub+zip"),
        ("notes.MD", b"# hi", "md", "text/markdown"),
        ("page.html", b"<p>hi</p>", "html", "text/html"),
        ("comic.cbz", epub_bytes(), "cbz", "application/vnd.comicbook+zip"),
        ("data.bin", b"\x00\x01\x02", "other", "application/octet-stream"),
        ("noextension", PDF_BYTES, "pdf", "application/pdf"),
        ("../../evil/path.txt", b"x", "txt", "text/plain"),
    ],
)
async def test_kind_is_inferred(
    auth: httpx.AsyncClient, book: dict[str, Any], name: str, data: bytes, kind: str, mime: str
) -> None:
    response = await upload(auth, book["id"], name, data)
    assert response.status_code == 201, response.text
    meta = response.json()
    assert meta["kind"] == kind
    assert meta["mime"].startswith(mime)
    assert meta["has_text"] is (kind in ("txt", "md"))
    assert "/" not in meta["filename"]


@pytest.mark.parametrize(
    ("name", "data"),
    [
        ("fake.pdf", b"this is not a pdf"),
        ("fake.epub", b"PK\x03\x04 broken"),
        ("plain-zip.epub", b"PK\x05\x06" + b"\x00" * 18),
        ("fake.cbz", b"nope"),
        ("binary.txt", b"abc\x00\x00def"),
    ],
)
async def test_content_must_match_extension(
    auth: httpx.AsyncClient, book: dict[str, Any], name: str, data: bytes
) -> None:
    response = await upload(auth, book["id"], name, data)
    assert response.status_code == 422, name
    assert response.json()["error"]["code"] == "invalid_file"


async def test_zip_without_epub_mimetype_is_not_an_epub(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("a.txt", "x")
    response = await upload(auth, book["id"], "x.epub", buffer.getvalue())
    assert response.status_code == 422


async def test_duplicate_upload_is_idempotent(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    first = await upload(auth, book["id"], "a.txt", TEXT)
    again = await upload(auth, book["id"], "renamed.txt", TEXT)
    assert (first.status_code, again.status_code) == (201, 200)
    assert again.json()["id"] == first.json()["id"]
    assert len((await auth.get(f"{API}/books/{book['id']}/files")).json()) == 1


async def test_files_are_listed_and_shown_on_the_book(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    await upload(auth, book["id"], "a.txt", TEXT)
    await upload(auth, book["id"], "b.pdf", PDF_BYTES)
    listed = (await auth.get(f"{API}/books/{book['id']}/files")).json()
    assert [f["filename"] for f in listed] == ["a.txt", "b.pdf"]
    detail = (await auth.get(f"{API}/books/{book['id']}")).json()
    assert [f["filename"] for f in detail["files"]] == ["a.txt", "b.pdf"]
    assert detail["has_file"] is True
    assert "sha256" in detail["files"][0]
    assert "data" not in detail["files"][0]


async def test_upload_to_unknown_book_is_404(auth: httpx.AsyncClient) -> None:
    response = await upload(auth, "00000000-0000-0000-0000-000000000000", "a.txt", TEXT)
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "book_not_found"


async def test_oversized_upload_is_refused(pg_url: str) -> None:
    async with running_client(pg_url, max_upload_mb=1) as http:
        await http.post(f"{API}/auth/login", json={"password": ADMIN_PASSWORD})
        created = await create_book(http, title="x")
        response = await upload(http, created["id"], "big.txt", b"a" * (1024 * 1024 + 1))
        assert response.status_code == 413


async def test_delete_file(auth: httpx.AsyncClient, book: dict[str, Any]) -> None:
    meta = (await upload(auth, book["id"], "a.txt", TEXT)).json()
    assert (await auth.delete(f"{API}/files/{meta['id']}")).status_code == 204
    gone = await auth.get(f"{API}/files/{meta['id']}")
    assert gone.status_code == 404
    assert gone.json()["error"]["code"] == "file_not_found"
    assert (await auth.delete(f"{API}/files/{meta['id']}")).status_code == 404
    assert (await auth.get(f"{API}/books/{book['id']}")).json()["has_file"] is False


async def test_deleting_a_book_deletes_its_files(
    auth: httpx.AsyncClient, book: dict[str, Any], session: AsyncSession
) -> None:
    await upload(auth, book["id"], "a.txt", TEXT)
    await auth.delete(f"{API}/books/{book['id']}")
    assert await session.scalar(text("SELECT count(*) FROM book_files")) == 0


async def test_text_endpoint_is_404_for_binary_kinds(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    meta = (await upload(auth, book["id"], "a.pdf", PDF_BYTES)).json()
    response = await auth.get(f"{API}/files/{meta['id']}/text")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "no_text_content"


# ------------------------------------------------------------------ streaming


@pytest.fixture
async def stored(auth: httpx.AsyncClient, book: dict[str, Any]) -> dict[str, Any]:
    data = bytes(range(256)) * 4  # 1024 distinguishable bytes
    meta = (await upload(auth, book["id"], "bytes.bin", data)).json()
    return {"url": f"{API}/files/{meta['id']}", "data": data, "meta": meta}


async def test_full_response_advertises_ranges_and_validators(
    auth: httpx.AsyncClient, stored: dict[str, Any]
) -> None:
    response = await auth.get(stored["url"])
    assert response.status_code == 200
    assert response.content == stored["data"]
    assert response.headers["accept-ranges"] == "bytes"
    assert response.headers["content-length"] == "1024"
    assert response.headers["etag"] == f'"{stored["meta"]["sha256"]}"'
    assert response.headers["content-disposition"].startswith("inline;")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["content-security-policy"] == "sandbox"


@pytest.mark.parametrize(
    ("header", "start", "end"),
    [
        ("bytes=0-0", 0, 0),
        ("bytes=0-99", 0, 99),
        ("bytes=100-199", 100, 199),
        ("bytes=1000-", 1000, 1023),
        ("bytes=-24", 1000, 1023),
        ("bytes=1000-5000", 1000, 1023),  # end clamped
        ("bytes=-5000", 0, 1023),  # suffix larger than file
        ("bytes=0-", 0, 1023),
    ],
)
async def test_single_range_returns_206(
    auth: httpx.AsyncClient, stored: dict[str, Any], header: str, start: int, end: int
) -> None:
    response = await auth.get(stored["url"], headers={"Range": header})
    assert response.status_code == 206, header
    assert response.content == stored["data"][start : end + 1]
    assert response.headers["content-range"] == f"bytes {start}-{end}/1024"
    assert response.headers["content-length"] == str(end - start + 1)


@pytest.mark.parametrize("header", ["bytes=1024-", "bytes=2000-3000", "bytes=-0", "bytes=9-3"])
async def test_unsatisfiable_range_returns_416(
    auth: httpx.AsyncClient, stored: dict[str, Any], header: str
) -> None:
    response = await auth.get(stored["url"], headers={"Range": header})
    assert response.status_code == 416
    assert response.headers["content-range"] == "bytes */1024"
    assert response.json()["error"]["code"] == "range_not_satisfiable"


@pytest.mark.parametrize("header", ["bytes=0-1,5-6", "items=0-5", "bytes=abc", "bytes=-", ""])
async def test_unsupported_or_malformed_range_is_ignored(
    auth: httpx.AsyncClient, stored: dict[str, Any], header: str
) -> None:
    response = await auth.get(stored["url"], headers={"Range": header})
    assert response.status_code == 200
    assert response.content == stored["data"]


async def test_if_range_validator_controls_range_handling(
    auth: httpx.AsyncClient, stored: dict[str, Any]
) -> None:
    etag = f'"{stored["meta"]["sha256"]}"'
    fresh = await auth.get(stored["url"], headers={"Range": "bytes=0-9", "If-Range": etag})
    assert fresh.status_code == 206
    stale = await auth.get(stored["url"], headers={"Range": "bytes=0-9", "If-Range": '"x"'})
    assert stale.status_code == 200
    assert len(stale.content) == 1024


async def test_conditional_get_and_head(auth: httpx.AsyncClient, stored: dict[str, Any]) -> None:
    etag = f'"{stored["meta"]["sha256"]}"'
    not_modified = await auth.get(stored["url"], headers={"If-None-Match": etag})
    assert not_modified.status_code == 304
    assert not_modified.content == b""
    head = await auth.head(stored["url"])
    assert head.status_code == 200
    assert head.content == b""
    assert head.headers["content-length"] == "1024"
    assert head.headers["accept-ranges"] == "bytes"
    head_range = await auth.head(stored["url"], headers={"Range": "bytes=10-19"})
    assert head_range.status_code == 206
    assert head_range.headers["content-length"] == "10"


async def test_download_flag_and_unicode_filename(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    meta = (await upload(auth, book["id"], "Der Zauberberg Ü.txt", TEXT)).json()
    disposition = (await auth.get(f"{API}/files/{meta['id']}")).headers["content-disposition"]
    assert disposition.startswith("inline;")
    assert "filename*=UTF-8''Der%20Zauberberg" in disposition
    attachment = await auth.get(f"{API}/files/{meta['id']}", params={"download": "true"})
    assert attachment.headers["content-disposition"].startswith("attachment;")


@pytest.mark.parametrize("name", ["..", ".", "...", "dir/..", "  "])
async def test_a_name_of_only_dots_or_blanks_is_stored_as_file(
    auth: httpx.AsyncClient, book: dict[str, Any], name: str
) -> None:
    response = await upload(auth, book["id"], name, PDF_BYTES)
    assert response.status_code == 201, response.text
    assert response.json()["filename"] == "file"


async def test_large_file_streams_in_chunks_and_ranges_cross_chunk_boundaries(
    auth: httpx.AsyncClient, book: dict[str, Any]
) -> None:
    data = os.urandom(2 * 1024 * 1024 + 4321)
    meta = (await upload(auth, book["id"], "large.bin", data)).json()
    url = f"{API}/files/{meta['id']}"
    assert (await auth.get(url)).content == data
    boundary = 1024 * 1024
    spanning = await auth.get(url, headers={"Range": f"bytes={boundary - 10}-{boundary + 9}"})
    assert spanning.content == data[boundary - 10 : boundary + 10]
    tail = await auth.get(url, headers={"Range": "bytes=-100"})
    assert tail.content == data[-100:]
    wide = await auth.get(url, headers={"Range": f"bytes=5-{2 * boundary + 20}"})
    assert wide.content == data[5 : 2 * boundary + 21]


async def test_empty_file_streams_as_empty(auth: httpx.AsyncClient, book: dict[str, Any]) -> None:
    meta = (await upload(auth, book["id"], "empty.txt", b"")).json()
    response = await auth.get(f"{API}/files/{meta['id']}")
    assert response.status_code == 200
    assert response.content == b""
    unsatisfiable = await auth.get(f"{API}/files/{meta['id']}", headers={"Range": "bytes=0-0"})
    assert unsatisfiable.status_code == 416
