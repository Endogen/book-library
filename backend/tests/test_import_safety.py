"""Hostile, damaged and incomplete archives: rejected as a whole or degraded per record."""

import io
import json
import os
import uuid
import zipfile
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import running_client
from tests.helpers import PDF_BYTES, png_bytes
from tests.transfer_support import (
    API,
    book_lines,
    build_archive,
    build_rich_library,
    export_all,
    import_archive,
    import_ok,
    open_archive,
    sha256,
)

MIB = 1024 * 1024


def error_of(response: httpx.Response, status: int) -> dict[str, Any]:
    assert response.status_code == status, response.text
    return response.json()["error"]


async def books_in_library(http: httpx.AsyncClient) -> int:
    return (await http.get(f"{API}/books", params={"limit": 1})).json()["total"]


@pytest.mark.parametrize(
    "content",
    [b"", b"definitely not a zip", b"PK\x03\x04 truncated", build_archive([])[:60]],
    ids=["empty", "text", "bad-header", "truncated"],
)
async def test_non_zip_and_corrupt_files_are_rejected(
    auth: httpx.AsyncClient, content: bytes
) -> None:
    error = error_of(await import_archive(auth, content), 422)
    assert error["code"] == "invalid_archive"


async def test_zip_without_manifest_or_books_is_rejected(auth: httpx.AsyncClient) -> None:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("hello.txt", "x")
    assert error_of(await import_archive(auth, buffer.getvalue()), 422)["code"] == "invalid_archive"
    no_books = io.BytesIO()
    with zipfile.ZipFile(no_books, "w") as archive:
        archive.writestr("manifest.json", json.dumps({"format": "codex-library", "version": 1}))
    error = error_of(await import_archive(auth, no_books.getvalue()), 422)
    assert error["code"] == "invalid_archive"


async def test_foreign_format_is_rejected(auth: httpx.AsyncClient) -> None:
    archive = build_archive([], manifest={"format": "something-else"})
    assert error_of(await import_archive(auth, archive), 422)["code"] == "invalid_archive"


@pytest.mark.parametrize("version", [2, 0, 99, "2.0", "abc", None, True])
async def test_unknown_major_version_is_rejected(auth: httpx.AsyncClient, version: Any) -> None:
    archive = build_archive([{"title": "Future"}], manifest={"version": version})
    error = error_of(await import_archive(auth, archive), 422)
    assert error["code"] == "unsupported_format_version"
    assert error["details"]["supported_versions"] == [1]
    assert await books_in_library(auth) == 0


@pytest.mark.parametrize("version", [1, "1", "1.7"])
async def test_same_major_version_is_accepted(auth: httpx.AsyncClient, version: Any) -> None:
    archive = build_archive([{"title": "Fine"}], manifest={"version": version, "extra_key": 1})
    assert (await import_ok(auth, archive))["imported"] == 1


@pytest.mark.parametrize(
    "name",
    ["../evil.txt", "/etc/passwd", "files/../../outside.bin", "a/./b", "C:/windows/x", "x//y"],
)
async def test_path_traversal_entries_reject_the_archive(
    auth: httpx.AsyncClient, name: str
) -> None:
    archive = build_archive([{"title": "Slip"}], extra={name: b"gotcha"})
    error = error_of(await import_archive(auth, archive), 422)
    assert error["code"] == "invalid_archive"
    assert error["details"]["reason"] == "unsafe path"
    assert await books_in_library(auth) == 0


async def test_compression_bomb_is_rejected_before_anything_is_read(
    auth: httpx.AsyncClient,
) -> None:
    archive = build_archive([{"title": "Bomb"}], extra={"files/x/zeros.bin": bytes(40 * MIB)})
    assert len(archive) < MIB  # tiny upload that expands to 40 MB
    error = error_of(await import_archive(auth, archive), 422)
    assert error["code"] == "invalid_archive"
    assert "zip bomb" in error["message"]
    assert await books_in_library(auth) == 0


async def test_upload_limit_is_enforced(pg_url: str) -> None:
    async with running_client(pg_url, max_upload_mb=1) as http:
        await http.post(f"{API}/auth/login", json={"password": "correct horse battery"})
        noise = b"".join(uuid.uuid4().bytes for _ in range(2 * MIB // 16))  # incompressible
        archive = build_archive([], extra={"files/x/big.bin": noise}, compress=zipfile.ZIP_STORED)
        response = await import_archive(http, archive)
        assert response.status_code == 413
        assert response.json()["error"]["code"] == "payload_too_large"
        small = await import_archive(http, build_archive([{"title": "Fits"}]))
        assert small.status_code == 200


async def test_encrypted_entries_are_rejected(auth: httpx.AsyncClient) -> None:
    archive = bytearray(build_archive([{"title": "Locked"}]))
    marker = archive.index(b"PK\x01\x02")  # first central directory header: flag bits at +8
    archive[marker + 8] |= 0x1
    error = error_of(await import_archive(auth, bytes(archive)), 422)
    assert error["code"] == "invalid_archive"


async def test_damaged_entry_content_is_detected(auth: httpx.AsyncClient) -> None:
    archive = bytearray(build_archive([{"title": "Damaged book"}], compress=zipfile.ZIP_STORED))
    position = archive.index(b"Damaged")
    archive[position] ^= 0xFF  # CRC mismatch
    error = error_of(await import_archive(auth, bytes(archive)), 422)
    assert error["code"] == "invalid_archive"
    assert await books_in_library(auth) == 0


async def test_books_hash_mismatch_with_manifest_is_rejected(auth: httpx.AsyncClient) -> None:
    text = json.dumps({"title": "Tampered"}) + "\n"
    entries = {"books.jsonl": {"sha256": sha256(b"something else"), "size": len(text)}}
    archive = build_archive(books_text=text, manifest={"entries": entries})
    assert error_of(await import_archive(auth, archive), 422)["code"] == "archive_integrity_error"
    good = {"books.jsonl": {"sha256": sha256(text.encode()), "size": len(text)}}
    ok = build_archive(books_text=text, manifest={"entries": good})
    assert (await import_ok(auth, ok))["imported"] == 1


def book_with_cover(ref: str) -> dict[str, Any]:
    return {"id": str(uuid.uuid4()), "title": f"Covered {ref[-6:]}", "cover_image": ref}


async def test_missing_image_imports_the_book_and_warns(auth: httpx.AsyncClient) -> None:
    ref = f"images/{sha256(b'nothing')}"
    result = await import_ok(auth, build_archive([book_with_cover(ref)]))
    assert result["imported"] == 1 and result["errors"] == []
    (warning,) = result["warnings"]
    assert warning["line"] == 1 and ref in warning["message"]
    books = (await auth.get(f"{API}/books")).json()["items"]
    assert books[0]["cover_image_id"] is None


async def test_image_with_wrong_hash_or_garbage_content_is_not_stored(
    auth: httpx.AsyncClient,
) -> None:
    image = png_bytes()
    wrong_name = f"images/{sha256(b'other')}"
    garbage = b"this is not an image"
    garbage_ref = f"images/{sha256(garbage)}"
    result = await import_ok(
        auth,
        build_archive(
            [book_with_cover(wrong_name), book_with_cover(garbage_ref)],
            extra={f"{wrong_name}.png": image, f"{garbage_ref}.png": garbage},
        ),
    )
    assert result["imported"] == 2 and len(result["warnings"]) == 2
    assert {w["line"] for w in result["warnings"]} == {1, 2}


async def file_book(path: str, data: bytes, sha: str | None = None) -> dict[str, Any]:
    ref = {
        "filename": "book.pdf", "kind": "pdf", "mime": "application/pdf",
        "size_bytes": len(data), "sha256": sha or sha256(data), "path": path,
    }  # fmt: skip
    return {"id": str(uuid.uuid4()), "title": f"With file {path}", "files": [ref]}


async def test_file_attachments_are_verified(auth: httpx.AsyncClient) -> None:
    ok_path = "files/1/book.pdf"
    books = [
        await file_book(ok_path, PDF_BYTES),
        await file_book("files/2/book.pdf", PDF_BYTES, sha="0" * 64),  # hash does not match
        await file_book("files/3/missing.pdf", PDF_BYTES),  # not in the archive
        await file_book("../../etc/passwd", PDF_BYTES),  # traversal in a reference
        await file_book("books.jsonl", PDF_BYTES),  # reference to a non-file entry
        await file_book("files/4/fake.pdf", b"not a pdf at all"),  # content is not a PDF
    ]
    extra = {
        ok_path: PDF_BYTES,
        "files/2/book.pdf": PDF_BYTES,
        "files/4/fake.pdf": b"not a pdf at all",
    }
    result = await import_ok(auth, build_archive(books, extra=extra))
    assert result["imported"] == 6
    assert sorted(w["line"] for w in result["warnings"]) == [2, 3, 4, 5, 6]
    listing = (await auth.get(f"{API}/books", params={"has_file": True})).json()
    assert listing["total"] == 1


async def test_oversized_line_is_reported_and_skipped(auth: httpx.AsyncClient) -> None:
    huge = json.dumps({"title": "x", "summary": os.urandom(3 * MIB).hex()})
    text = (
        json.dumps({"title": "Before"}) + "\n" + huge + "\n" + json.dumps({"title": "After"}) + "\n"
    )
    result = await import_ok(auth, build_archive(books_text=text))
    assert result["imported"] == 2
    assert [e["line"] for e in result["errors"]] == [2]


async def test_exported_archive_with_flipped_image_byte_still_imports_books(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    await build_rich_library(auth, session)
    exported = open_archive(await export_all(auth))
    image_name = next(n for n in exported.namelist() if n.startswith("images/"))
    damaged = {n: exported.read(n) for n in exported.namelist()}
    damaged[image_name] = bytes([damaged[image_name][0] ^ 1]) + damaged[image_name][1:]
    lines = book_lines(exported)
    archive = build_archive(
        lines, extra={n: d for n, d in damaged.items() if n.startswith(("images/", "files/"))}
    )
    for book in lines:
        await auth.delete(f"{API}/books/{book['id']}")
    result = await import_ok(auth, archive)
    assert result["imported"] == 7
    assert 1 <= len(result["warnings"]) <= 3
    assert all("hash" in w["message"] for w in result["warnings"])


def archive_with_manifest(manifest: bytes) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("manifest.json", manifest)
        archive.writestr("books.jsonl", b"")
    return buffer.getvalue()


@pytest.mark.parametrize(
    "manifest",
    [
        b"[1, 2, 3]",
        b"{broken",
        json.dumps({"format": "codex-library", "version": 1}).encode(),
        json.dumps({"format": "codex-library", "version": 1, "exported_at": "yesterday"}).encode(),
    ],
    ids=["array", "not-json", "missing-fields", "bad-timestamp"],
)
async def test_malformed_manifests_are_rejected(auth: httpx.AsyncClient, manifest: bytes) -> None:
    error = error_of(await import_archive(auth, archive_with_manifest(manifest)), 422)
    assert error["code"] == "invalid_archive"
    assert "manifest" in error["message"]
