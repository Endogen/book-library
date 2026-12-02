"""Import: round trip, dedupe, strategies, dry run, idempotency, crash safety."""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from booklib.exporting import importer
from booklib.models.enums import Availability
from booklib.services import price_history
from tests.helpers import create_book, ean13
from tests.transfer_support import (
    API,
    book_lines,
    build_archive,
    build_rich_library,
    export_all,
    import_archive,
    import_ok,
    open_archive,
    snapshot_library,
    wipe_library,
)

OLD = "2020-01-01T00:00:00Z"
NEW = "2099-01-01T00:00:00Z"


def record(title: str = "Imported", **fields: Any) -> dict[str, Any]:
    return {"id": str(uuid.uuid4()), "title": title, "authors": ["Some Author"], **fields}


async def count_books(http: httpx.AsyncClient) -> int:
    return (await http.get(f"{API}/books", params={"limit": 1})).json()["total"]


async def get_book(http: httpx.AsyncClient, book_id: str) -> dict[str, Any]:
    response = await http.get(f"{API}/books/{book_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def test_import_requires_login(anonymous: httpx.AsyncClient) -> None:
    response = await import_archive(anonymous, build_archive([]))
    assert response.status_code == 401


async def test_round_trip_restores_every_field_image_file_and_price_point(
    auth: httpx.AsyncClient, session: AsyncSession, engine: AsyncEngine
) -> None:
    await build_rich_library(auth, session)
    before = await snapshot_library(auth)
    archive = await export_all(auth)
    await wipe_library(engine)
    assert await count_books(auth) == 0

    result = await import_ok(auth, archive)

    assert result["imported"] == 7
    assert result["skipped"] == result["updated"] == 0
    assert result["errors"] == result["warnings"] == result["conflicts"] == []
    assert result["dry_run"] is False
    after = await snapshot_library(auth)
    assert after == before
    dune = next(b for b in after.values() if b["title"] == "Dune")
    assert len(dune["price_history"]) == 3 and dune["files"][0]["kind"] == "epub"
    assert dune["cover_image_id"] is not None


async def test_restored_library_exports_identically(
    auth: httpx.AsyncClient, session: AsyncSession, engine: AsyncEngine
) -> None:
    await build_rich_library(auth, session)
    data = await export_all(auth)
    first = open_archive(data)
    await wipe_library(engine)
    await import_ok(auth, data)
    second = open_archive(await export_all(auth))
    assert first.read("books.jsonl") == second.read("books.jsonl")
    assert first.namelist() == second.namelist()


async def test_import_into_non_empty_library_only_adds_missing(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    library = await build_rich_library(auth, session)
    archive = await export_all(auth)
    await auth.delete(f"{API}/books/{library['Neuromancer']['id']}")
    await auth.delete(f"{API}/books/{library['Die Verwandlung']['id']}")
    local = await create_book(auth, title="Only Local", notes="keep me")

    result = await import_ok(auth, archive)

    assert (result["imported"], result["skipped"], result["updated"]) == (2, 5, 0)
    assert await count_books(auth) == 8
    assert (await get_book(auth, local["id"]))["notes"] == "keep me"
    restored = await get_book(auth, library["Neuromancer"]["id"])
    assert restored["created_at"] == library["Neuromancer"]["created_at"]


async def test_second_import_is_a_noop(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    await build_rich_library(auth, session)
    archive = await export_all(auth)
    before = await snapshot_library(auth)
    for strategy in ("skip", "update"):
        result = await import_ok(auth, archive, strategy=strategy)
        assert (result["imported"], result["skipped"], result["updated"]) == (0, 7, 0)
        assert result["conflicts"] == result["errors"] == []
        assert await snapshot_library(auth) == before


async def test_importing_twice_into_an_empty_library_converges(
    auth: httpx.AsyncClient, session: AsyncSession, engine: AsyncEngine
) -> None:
    await build_rich_library(auth, session)
    archive = await export_all(auth)
    await wipe_library(engine)
    first = await import_ok(auth, archive)
    state = await snapshot_library(auth)
    second = await import_ok(auth, archive)
    assert (first["imported"], second["imported"], second["skipped"]) == (7, 0, 7)
    assert await snapshot_library(auth) == state
    images = (await _scalar(session, "SELECT count(*) FROM images"), 2)
    files = (await _scalar(session, "SELECT count(*) FROM book_files"), 3)
    assert images[0] == images[1] and files[0] == files[1]


async def _scalar(session: AsyncSession, sql: str) -> Any:
    return await session.scalar(text(sql))


async def test_dry_run_changes_nothing_and_previews(
    auth: httpx.AsyncClient, session: AsyncSession, engine: AsyncEngine
) -> None:
    library = await build_rich_library(auth, session)
    archive = await export_all(auth)
    await auth.delete(f"{API}/books/{library['Dune']['id']}")
    before = await snapshot_library(auth)
    images_before = await _scalar(session, "SELECT count(*) FROM images")

    result = await import_ok(auth, archive, dry_run=True)

    assert result["dry_run"] is True
    assert (result["imported"], result["skipped"]) == (1, 6)
    actions = {item["title"]: item["action"] for item in result["items_preview"]}
    assert actions["Dune"] == "import" and actions["The Hobbit"] == "skip"
    assert {"line", "title", "authors", "barcode", "action"} <= set(result["items_preview"][0])
    assert await snapshot_library(auth) == before
    assert await _scalar(session, "SELECT count(*) FROM images") == images_before
    await wipe_library(engine)
    assert (await import_ok(auth, archive, dry_run=True))["imported"] == 7
    assert await count_books(auth) == 0


async def test_dedupe_by_barcode_then_by_title_and_first_author(
    auth: httpx.AsyncClient,
) -> None:
    barcode = ean13("978000000001")
    existing = await create_book(auth, title="Has Barcode", authors=["Ann"], barcode=barcode)
    manual = await create_book(auth, title="  The   Étude ", authors=["Ann Author", "Bob"])
    records = [
        record("Different Title", barcode=barcode),  # same barcode -> same book
        record("the etude", authors=["ANN AUTHOR"]),  # normalised title + first author
        record("The Étude", authors=["Somebody Else"]),  # other author -> new book
        record("Has Barcode", authors=["Ann"], barcode=ean13("978000000002")),  # other barcode
    ]
    result = await import_ok(auth, build_archive(records))
    assert (result["imported"], result["skipped"]) == (2, 2)
    assert await count_books(auth) == 4
    assert {c["existing_id"] for c in result["conflicts"]} <= {existing["id"], manual["id"]}


async def test_duplicates_inside_one_archive_are_imported_once(auth: httpx.AsyncClient) -> None:
    same = record("Twice", barcode=ean13("978000000011"))
    result = await import_ok(auth, build_archive([same, {**same, "id": str(uuid.uuid4())}]))
    assert (result["imported"], result["skipped"]) == (1, 1)


async def test_id_collision_with_other_barcode_gets_a_new_id(auth: httpx.AsyncClient) -> None:
    mine = await create_book(auth, title="Mine", barcode=ean13("978000000021"))
    foreign = record("Foreign", id=mine["id"], barcode=ean13("978000000022"))
    result = await import_ok(auth, build_archive([foreign]))
    assert result["imported"] == 1
    assert result["conflicts"][0]["existing_id"] == mine["id"]
    assert (await get_book(auth, mine["id"]))["title"] == "Mine"
    found = (await auth.get(f"{API}/books/by-barcode/{ean13('978000000022')}")).json()
    assert found["title"] == "Foreign" and found["id"] != mine["id"]


async def test_skip_reports_a_conflict_for_books_that_differ(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Dune", authors=["Frank Herbert"], publisher="Chilton")
    incoming = record("Dune", id=book["id"], authors=["Frank Herbert"], publisher="Ace")
    result = await import_ok(auth, build_archive([incoming]), strategy="skip")
    assert (result["skipped"], result["updated"]) == (1, 0)
    (conflict,) = result["conflicts"]
    assert conflict["title"] == "Dune" and conflict["existing_id"] == book["id"]
    assert "publisher" in conflict["reason"]
    assert (await get_book(auth, book["id"]))["publisher"] == "Chilton"


async def test_update_with_an_older_record_only_fills_gaps(auth: httpx.AsyncClient) -> None:
    book = await create_book(
        auth, title="Dune", authors=["Frank Herbert"], publisher="Chilton", rating=4
    )
    incoming = record(
        "Dune", id=book["id"], authors=["Frank Herbert"], publisher="Ace", rating=None,
        notes="from backup", tags=["scifi"], updated_at=OLD,
    )  # fmt: skip
    result = await import_ok(auth, build_archive([incoming]), strategy="update")
    assert (result["updated"], result["imported"]) == (1, 0)
    merged = await get_book(auth, book["id"])
    assert merged["publisher"] == "Chilton"  # both set, local is newer -> local wins
    assert merged["rating"] == 4  # a null never overwrites
    assert merged["notes"] == "from backup" and merged["tags"] == ["scifi"]  # gaps are filled
    assert merged["updated_at"] == book["updated_at"]  # newer timestamp is kept


async def test_update_with_a_newer_record_wins_conflicts(auth: httpx.AsyncClient) -> None:
    book = await create_book(
        auth, title="Dune", authors=["Frank Herbert"], publisher="Chilton", rating=4, notes="mine"
    )
    incoming = record(
        "Dune", id=book["id"], authors=["Frank Herbert"], publisher="Ace", rating=None,
        notes="", read_status="read", is_signed=True, updated_at=NEW,
    )  # fmt: skip
    await import_ok(auth, build_archive([incoming]), strategy="update")
    merged = await get_book(auth, book["id"])
    assert merged["publisher"] == "Ace"
    assert merged["rating"] == 4 and merged["notes"] == "mine"  # empties never overwrite
    assert merged["read_status"] == "read" and merged["is_signed"] is True
    assert merged["updated_at"].startswith("2099-01-01T00:00:00")
    again = await import_ok(auth, build_archive([incoming]), strategy="update")
    assert (again["updated"], again["skipped"]) == (0, 1)


async def test_update_adds_missing_price_points_and_files_only(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    library = await build_rich_library(auth, session)
    dune = library["Dune"]
    archive = open_archive(await export_all(auth))
    line = next(r for r in book_lines(archive) if r["id"] == dune["id"])
    line["price_history"].append(
        {"price": 30.5, "currency": "EUR", "availability": "in_stock", "source": "new",
         "checked_at": "2026-06-01T10:00:00Z"}
    )  # fmt: skip
    changed = build_archive(
        [line],
        extra={
            n: archive.read(n) for n in archive.namelist() if n.startswith(("files/", "images/"))
        },
    )
    result = await import_ok(auth, changed, strategy="update")
    assert (result["updated"], result["skipped"]) == (1, 0)
    points = (await auth.get(f"{API}/books/{dune['id']}/price-history")).json()
    assert len(points) == 4
    assert len((await get_book(auth, dune["id"]))["files"]) == 1


async def test_barcode_owned_by_another_book_is_not_stolen(auth: httpx.AsyncClient) -> None:
    owner = await create_book(auth, title="Owner", barcode=ean13("978000000031"))
    plain = await create_book(auth, title="Plain", authors=["Zed"])
    incoming = record("Plain", id=plain["id"], authors=["Zed"], barcode=owner["barcode"])
    result = await import_ok(auth, build_archive([incoming]), strategy="update")
    assert any(c["existing_id"] == owner["id"] for c in result["conflicts"])
    assert (await get_book(auth, plain["id"]))["barcode"] is None


async def test_records_are_validated_and_bad_lines_do_not_abort(auth: httpx.AsyncClient) -> None:
    good = '{"title": "Good One", "authors": ["A"]}'
    lines = [
        good,
        "{not json",
        '{"title": "Bad Rating", "rating": 9}',
        '{"title": 5}',
        '{"authors": ["no title"]}',
        '{"title": "Strict", "page_count": "12"}',
        '{"title": "Bad Enum", "binding": "scroll"}',
        '{"title": "Bad Barcode", "barcode": "123"}',
        "[1, 2]",
        "",
        '{"title": "Also Good", "unknown_future_field": {"x": 1}}',
    ]
    result = await import_ok(auth, build_archive(books_text="\n".join(lines) + "\n"))
    assert result["imported"] == 2
    assert [e["line"] for e in result["errors"]] == [2, 3, 4, 5, 6, 7, 8, 9]
    assert "rating" in result["errors"][1]["message"]
    assert "page_count" in result["errors"][4]["message"]
    assert await count_books(auth) == 2


async def test_import_normalises_like_the_editor(auth: httpx.AsyncClient) -> None:
    code = ean13("978026110221")
    hyphenated = f"{code[:3]}-{code[3]}-{code[4:7]}-{code[7:12]}-{code[12]}"
    line = record("  Cleaned  ", barcode=hyphenated, tags=["a", " a ", ""], language="EN")
    await import_ok(auth, build_archive([line]))
    book = (await auth.get(f"{API}/books/by-barcode/{code}")).json()
    assert (book["title"], book["tags"], book["language"]) == ("Cleaned", ["a"], "en")
    assert book["isbn10"] is not None


@pytest.fixture
def small_batches(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(importer, "COMMIT_WEIGHT", 2)


async def test_a_crash_midway_leaves_a_consistent_state_and_a_rerun_completes(
    auth: httpx.AsyncClient,
    session: AsyncSession,
    engine: AsyncEngine,
    small_batches: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await build_rich_library(auth, session)
    before = await snapshot_library(auth)
    archive = await export_all(auth)
    await wipe_library(engine)

    real, calls = importer._insert_book, []

    async def crashing(*args: Any, **kwargs: Any) -> int:
        calls.append(1)
        if len(calls) == 6:
            raise RuntimeError("power failure")
        return await real(*args, **kwargs)

    monkeypatch.setattr(importer, "_insert_book", crashing)
    with pytest.raises(RuntimeError):
        await import_archive(auth, archive)
    monkeypatch.setattr(importer, "_insert_book", real)

    survivors = await snapshot_library(auth)
    assert 0 < len(survivors) < 7  # whole batches were committed, the open one rolled back
    assert all(book == before[book_id] for book_id, book in survivors.items())  # none half-written

    result = await import_ok(auth, archive)
    assert result["imported"] == 7 - len(survivors)
    assert result["skipped"] == len(survivors)
    assert await snapshot_library(auth) == before


async def test_update_takes_the_live_block_as_a_unit(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    book = await create_book(auth, title="Priced", authors=["P"])
    await price_history.record_price(
        session,
        uuid.UUID(book["id"]),
        price=Decimal("10.00"),
        currency="EUR",
        availability=Availability.in_stock,
        source="shop-a",
        checked_at=datetime(2024, 5, 1, tzinfo=UTC),
    )

    def live(price: float | None, when: str | None, source: str) -> dict[str, Any]:
        return {
            "live_price": price, "live_currency": "EUR", "live_availability": "out_of_stock",
            "live_source": source, "live_checked_at": when,
        }  # fmt: skip

    base = record("Priced", id=book["id"], authors=["P"])
    older = build_archive([{**base, **live(5.0, "2023-01-01T00:00:00Z", "old-shop")}])
    empty = build_archive([{**base, **live(None, None, "")}])
    newer = build_archive([{**base, **live(99.0, "2025-01-01T00:00:00Z", "new-shop")}])

    for archive, expected in ((older, 10.0), (empty, 10.0), (newer, 99.0)):
        await import_ok(auth, archive, strategy="update")
        current = await get_book(auth, book["id"])
        assert current["live_price"] == expected
        assert current["live_source"] == ("shop-a" if expected == 10.0 else "new-shop")


async def test_roundtrip_restores_files_with_clashing_and_unicode_names(
    auth: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    book = await create_book(auth, title="Many files", authors=["F"])
    names = [("README", b"one"), ("README", b"two"), ("Café Übersicht.txt", b"three")]
    for name, data in names:
        await auth.post(f"{API}/books/{book['id']}/files", files={"file": (name, data)})
    before = await snapshot_library(auth)
    archive = await export_all(auth)
    await wipe_library(engine)
    await import_ok(auth, archive)
    assert await snapshot_library(auth) == before


async def test_ids_that_belong_to_other_rows_are_replaced_not_stolen(
    auth: httpx.AsyncClient, session: AsyncSession, engine: AsyncEngine
) -> None:
    library = await build_rich_library(auth, session)
    data = await export_all(auth)
    archive = open_archive(data)
    dune = next(r for r in book_lines(archive) if r["id"] == library["Dune"]["id"])
    point_id, file_id = dune["price_history"][0]["id"], dune["files"][0]["id"]
    await wipe_library(engine)
    other = await create_book(auth, title="Squatter")
    async with engine.begin() as conn:
        await conn.execute(
            text(
                "INSERT INTO price_history (id, book_id, price, availability, source, checked_at) "
                "VALUES (:i, :b, 1, 'unknown', 'x', now())"
            ),
            {"i": point_id, "b": other["id"]},
        )
        await conn.execute(
            text(
                "INSERT INTO book_files (id, book_id, kind, filename, mime, size_bytes, sha256, "
                "data)"
                " VALUES (:i, :b, 'other', 'x.bin', 'text/x', 1, 'ab', decode('00', 'hex'))"
            ),
            {"i": file_id, "b": other["id"]},
        )
    result = await import_ok(auth, data)
    assert result["imported"] == 7 and result["errors"] == []
    assert len((await get_book(auth, library["Dune"]["id"]))["files"]) == 1
    assert len((await auth.get(f"{API}/books/{library['Dune']['id']}/price-history")).json()) == 3
    assert len((await auth.get(f"{API}/books/{other['id']}/price-history")).json()) == 1


async def test_a_record_the_database_rejects_is_reported_and_the_rest_goes_on(
    auth: httpx.AsyncClient,
) -> None:
    lines = ['{"title": "Has \u0000 NUL"}', '{"title": "Fine"}']
    result = await import_ok(auth, build_archive(books_text="\n".join(lines) + "\n"))
    assert (result["imported"], len(result["errors"])) == (1, 1)
    assert result["errors"][0]["line"] == 1
    assert await count_books(auth) == 1
