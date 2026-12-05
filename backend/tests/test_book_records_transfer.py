"""Reading log, loans, quotes and review through `.codex` export and import."""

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
    import_ok,
    open_archive,
    snapshot_library,
    wipe_library,
)


async def rich_book(http: httpx.AsyncClient) -> dict[str, Any]:
    book = await create_book(
        http,
        title="Dune",
        review="A classic.",
        read_status="read",
        started_date="2015-03-01",
        read_date="2015-04-01",
    )
    url = f"{API}/books/{book['id']}"
    await http.patch(url, json={"read_status": "unread"})
    await http.patch(
        url, json={"read_status": "reading", "started_date": "2026-11-01", "current_page": 212}
    )
    loan = (
        await http.post(f"{url}/loans", json={"borrower": "Cleo", "lent_on": "2025-01-01"})
    ).json()
    await http.patch(f"{url}/loans/{loan['id']}", json={"returned_on": "2025-02-01"})
    await http.post(
        f"{url}/loans", json={"borrower": "Anna", "lent_on": "2026-10-01", "due_on": "2026-11-01"}
    )
    await http.post(
        f"{url}/quotes", json={"text": "Fear is the mind-killer.", "page": "8", "note": "Litany"}
    )
    return book


async def test_a_round_trip_keeps_every_read_loan_quote_and_the_review(
    auth: httpx.AsyncClient, engine: AsyncEngine
) -> None:
    await rich_book(auth)
    before = await snapshot_library(auth)
    archive = await export_all(auth)
    (line,) = book_lines(open_archive(archive))
    assert [r["outcome"] for r in line["readings"]] == ["read", "reading"]
    assert [loan["borrower"] for loan in line["loans"]] == ["Cleo", "Anna"]
    assert "book_id" not in line["readings"][0]

    await wipe_library(engine)
    result = await import_ok(auth, archive)

    assert result["imported"] == 1
    assert result["warnings"] == []
    assert await snapshot_library(auth) == before


async def test_importing_again_adds_only_what_is_new(auth: httpx.AsyncClient) -> None:
    book = await rich_book(auth)
    archive = await export_all(auth)
    await auth.post(f"{API}/books/{book['id']}/quotes", json={"text": "Added after the backup."})
    result = await import_ok(auth, archive, strategy="update")
    assert result["imported"] == 0
    record = (await auth.get(f"{API}/books/{book['id']}")).json()
    assert len(record["readings"]) == 2
    assert len(record["loans"]) == 2
    assert [q["text"] for q in record["quotes"]] == [
        "Fear is the mind-killer.",
        "Added after the backup.",
    ]


async def test_an_archive_from_before_the_log_builds_it_from_the_book_fields(
    auth: httpx.AsyncClient,
) -> None:
    finished = {
        "id": str(uuid.uuid4()),
        "title": "Read",
        "read_status": "read",
        "started_date": "2020-01-01",
        "read_date": "2020-02-01",
    }
    current = {
        "id": str(uuid.uuid4()),
        "title": "Going",
        "read_status": "reading",
        "started_date": "2026-11-01",
        "lent_to": "Ben",
    }
    untouched = {"id": str(uuid.uuid4()), "title": "Pile"}
    result = await import_ok(auth, build_archive([finished, current, untouched]))
    assert result["imported"] == 3

    read = (await auth.get(f"{API}/books/{finished['id']}")).json()
    assert [(r["outcome"], r["started_on"], r["finished_on"]) for r in read["readings"]] == [
        ("read", "2020-01-01", "2020-02-01")
    ]
    going = (await auth.get(f"{API}/books/{current['id']}")).json()
    assert [r["outcome"] for r in going["readings"]] == ["reading"]
    assert [
        (loan["borrower"], loan["lent_on"], loan["returned_on"]) for loan in going["loans"]
    ] == [("Ben", None, None)]
    assert going["lent_to"] == "Ben"
    pile = (await auth.get(f"{API}/books/{untouched['id']}")).json()
    assert pile["readings"] == pile["loans"] == []


async def test_a_second_open_read_or_loan_in_an_archive_is_left_out_with_a_warning(
    auth: httpx.AsyncClient,
) -> None:
    line = {
        "id": str(uuid.uuid4()),
        "title": "Odd",
        "read_status": "reading",
        "readings": [{"outcome": "reading", "started_on": "2026-01-01"}, {"outcome": "reading"}],
        "loans": [{"borrower": "A"}, {"borrower": "B"}],
    }
    result = await import_ok(auth, build_archive([line]))
    assert len(result["warnings"]) == 2
    book = (await auth.get(f"{API}/books/{line['id']}")).json()
    assert len(book["readings"]) == 1
    assert book["lent_to"] == "A"
