"""A realistic library (300 books, covers, 36 MB of digital copies) moves in bounded memory."""

import io
import os
import tempfile
import tracemalloc
from dataclasses import dataclass
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from sqlalchemy.ext.asyncio import AsyncEngine

from booklib.exporting.export import ExportOptions
from booklib.exporting.importer import ImportOptions
from booklib.exporting.reader import ArchiveLimits
from booklib.services import transfer
from tests.helpers import PDF_BYTES, png_bytes
from tests.transfer_support import API, open_archive, wipe_library

MIB = 1024 * 1024
BOOKS = 300
FILE_MIB = 12
BIG_FILES = [PDF_BYTES + os.urandom(FILE_MIB * MIB) for _ in range(3)]  # incompressible PDFs


@dataclass
class Peak:
    archive_bytes: int
    peak_bytes: int


@pytest.fixture
async def big_library(auth: httpx.AsyncClient) -> int:
    ids = []
    for number in range(BOOKS):
        body = {"title": f"Book {number:04d}", "authors": [f"Author {number % 40}"], "tags": ["t"]}
        response = await auth.post(f"{API}/books", json=body)
        assert response.status_code == 201
        ids.append(response.json()["id"])
    for number in range(150):  # 150 distinct covers, shared by pairs of books
        cover = png_bytes((number, 255 - number, 90), size=(60 + number % 7, 90))
        for target in (ids[number], ids[number + 150]):
            await auth.post(f"{API}/books/{target}/cover", files={"file": ("c.png", cover)})
    uploads = [(f"big{n}.pdf", data) for n, data in enumerate(BIG_FILES)]
    for name, data in (*uploads, ("notes.txt", b"small text\n")):
        response = await auth.post(f"{API}/books/{ids[0]}/files", files={"file": (name, data)})
        assert response.status_code == 201, response.text
    return BOOKS


async def export_peak(app: FastAPI) -> tuple[io.IOBase, Peak]:
    tracemalloc.start()
    try:
        target = await transfer.export_archive(
            app.state.session_factory, app.state.provider_registry, ExportOptions()
        )
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    return target, Peak(target.seek(0, 2), peak)


async def import_peak(app: FastAPI, source: Any) -> Peak:
    limits = ArchiveLimits.from_settings(app.state.settings)
    tracemalloc.start()
    try:
        async with app.state.session_factory() as session:
            result = await transfer.import_archive(
                session, source, ImportOptions(), limits, app.state.provider_registry
            )
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert result.imported == BOOKS and result.errors == [] and result.warnings == []
    return Peak(source.seek(0, 2), peak)


async def test_export_and_import_stay_memory_bounded(
    app: FastAPI, big_library: int, engine: AsyncEngine
) -> None:
    target, export = await export_peak(app)
    with target:
        assert export.archive_bytes > 3 * FILE_MIB * MIB
        assert export.peak_bytes < 12 * MIB, f"export peaked at {export.peak_bytes / MIB:.1f} MiB"
        target.seek(0)
        with tempfile.TemporaryFile() as on_disk:  # the upload as the web framework spools it
            while chunk := target.read(MIB):
                on_disk.write(chunk)
            on_disk.seek(0)
            await wipe_library(engine)
            on_disk.seek(0)
            restored = await import_peak(app, on_disk)
    biggest = len(BIG_FILES[0])
    # one digital copy at a time (the driver holds a few copies of it), never the whole archive
    assert restored.peak_bytes < biggest * 5, (
        f"import peaked at {restored.peak_bytes / MIB:.1f} MiB"
    )


async def test_http_export_declares_its_length_and_streams(
    auth: httpx.AsyncClient, big_library: int
) -> None:
    response = await auth.post(f"{API}/export", json={})
    assert response.status_code == 200
    assert int(response.headers["content-length"]) == len(response.content) > 3 * FILE_MIB * MIB
    archive = open_archive(response.content)
    assert len([n for n in archive.namelist() if n.startswith("images/")]) == 150
    pdf = next(n for n in archive.namelist() if n.endswith("big0.pdf"))
    assert archive.getinfo(pdf).compress_type == 0
