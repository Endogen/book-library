"""Physical dimensions survive export and import; archives from before they existed still load."""

import uuid
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncEngine

from tests.helpers import create_book
from tests.transfer_support import (
    API,
    book_lines,
    build_archive,
    export_all,
    import_archive,
    import_ok,
    open_archive,
    wipe_library,
)

HEIGHT_ONLY = {"height_mm": 220.0, "width_mm": None, "thickness_mm": None}
SIZED = {"height_mm": 198.0, "width_mm": 129.0, "thickness_mm": 30.0}


def record(title: str, **fields: Any) -> dict[str, Any]:
    return {"id": str(uuid.uuid4()), "title": title, "authors": ["Some Author"], **fields}


async def stored(http: httpx.AsyncClient, book_id: str) -> dict[str, Any]:
    return (await http.get(f"{API}/books/{book_id}")).json()


async def test_dimensions_round_trip_through_a_codex_archive(
    auth: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    sized = await create_book(auth, title="Sized", dimensions=SIZED)
    partial = await create_book(auth, title="Height only", dimensions={"height_mm": 220})
    plain = await create_book(auth, title="Unmeasured")
    archive = await export_all(auth)
    lines = {line["title"]: line for line in book_lines(open_archive(archive))}
    assert lines["Sized"]["dimensions"] == SIZED
    assert lines["Height only"]["dimensions"] == HEIGHT_ONLY
    assert lines["Unmeasured"]["dimensions"] is None

    await wipe_library(engine)
    result = await import_ok(auth, archive)
    assert (result["imported"], result["errors"]) == (3, [])
    assert (await stored(auth, sized["id"]))["dimensions"] == SIZED
    assert (await stored(auth, partial["id"]))["dimensions"] == HEIGHT_ONLY
    assert (await stored(auth, plain["id"]))["dimensions"] is None


async def test_an_archive_written_before_dimensions_existed_imports_without_them(
    auth: httpx.AsyncClient,
) -> None:
    old = record("Old backup")  # no "dimensions" key at all
    result = await import_ok(auth, build_archive([old]))
    assert (result["imported"], result["errors"]) == (1, [])
    assert (await stored(auth, old["id"]))["dimensions"] is None


async def test_update_import_fills_missing_sizes_and_never_erases_known_ones(
    auth: httpx.AsyncClient,
) -> None:
    unmeasured = await create_book(auth, title="Dune", authors=["Frank Herbert"])
    measured = await create_book(
        auth, title="Emma", authors=["Jane Austen"], dimensions={"height_mm": 190}
    )
    incoming = [
        record("Dune", id=unmeasured["id"], authors=["Frank Herbert"], dimensions=SIZED),
        record("Emma", id=measured["id"], authors=["Jane Austen"], dimensions=None),
    ]
    await import_ok(auth, build_archive(incoming), strategy="update")
    assert (await stored(auth, unmeasured["id"]))["dimensions"] == SIZED
    assert (await stored(auth, measured["id"]))["dimensions"]["height_mm"] == 190.0


async def test_an_implausible_size_rejects_only_that_line(auth: httpx.AsyncClient) -> None:
    lines = [
        record("Fine", dimensions=SIZED),
        record("Absurd", dimensions={"height_mm": 12000}),
    ]
    response = await import_archive(auth, build_archive(lines))
    result = response.json()
    assert result["imported"] == 1
    (error,) = result["errors"]
    assert "height_mm" in error["message"]
