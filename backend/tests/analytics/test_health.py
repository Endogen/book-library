"""Data-quality checks: pure helpers plus GET /analytics/health on hand-computed libraries."""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.services.analytics import health
from booklib.services.analytics.health import BarcodeRow
from tests.analytics.support import set_dates, small_library
from tests.helpers import create_book

HEALTH = "/api/v1/analytics/health"
BOOKS = "/api/v1/analytics/books"


# ------------------------------------------------------------------------ pure helpers


def test_fold_ignores_case_accents_and_punctuation() -> None:
    assert health.fold("  Gabriel García-Márquez! ") == "gabriel garcia marquez"


def test_probable_duplicates_ignore_articles_case_and_punctuation() -> None:
    rows = [
        ("1", "The Hobbit", "Tolkien"),
        ("2", "hobbit!", "TOLKIEN"),
        ("3", "Hobbit", "Someone Else"),
        ("4", "Dune", None),
        ("5", "Dune", None),
        ("6", "", None),
        ("7", "", None),
    ]
    groups = health.probable_duplicates(rows)
    assert sorted(sorted(i for i, _ in g) for g in groups) == [["1", "2"], ["4", "5"]]


@pytest.mark.parametrize(
    ("code", "valid"),
    [
        ("9780306406157", True),  # EAN-13
        ("9780306406158", False),
        ("036000291452", True),  # UPC-A
        ("96385074", True),  # EAN-8
        ("96385075", False),
        ("12345", False),
        ("97803064061X7", False),
    ],
)
def test_gtin_checksum(code: str, valid: bool) -> None:
    assert health.gtin_valid(code) is valid


def test_near_identical_barcodes_find_typos_swaps_and_shared_isbn10() -> None:
    rows = [
        BarcodeRow("a", "9780306406157", None, "A"),
        BarcodeRow("b", "9780306406157"[:-2] + "75", None, "B"),  # adjacent swap
        BarcodeRow("c", "9780306406167", None, "C"),  # one digit off from a
        BarcodeRow("d", "9999999999994", "0306406152", "D"),
        BarcodeRow("e", "9111111111116", "0306406152", "E"),  # shares an ISBN-10 with d
        BarcodeRow("f", "9555555555558", None, "F"),
    ]
    groups = health.near_identical_barcodes(rows)
    assert sorted(groups) == [["a", "b", "c"], ["d", "e"]]


def test_author_variants() -> None:
    names = [
        "J.R.R. Tolkien",
        "Tolkien, J.R.R.",  # word order
        "Terry Pratchett",
        "Terry Pratchet",  # typo
        "Ann Leckie",
        "Ann Lecky",  # too short for fuzzy matching
        "Neil Gaiman",
    ]
    groups = health.author_variants(names)
    assert sorted(groups) == [
        ["J.R.R. Tolkien", "Tolkien, J.R.R."],
        ["Terry Pratchet", "Terry Pratchett"],
    ]
    assert health.author_variants([]) == []


def test_completeness_score_is_a_weighted_share_of_filled_slots() -> None:
    nothing_missing = {c.key: 0 for c in health.MISSING_CHECKS}
    assert health.completeness_score(10, nothing_missing) == 100
    everything_missing = {c.key: 10 for c in health.MISSING_CHECKS}
    assert health.completeness_score(10, everything_missing) == 0
    assert health.completeness_score(0, nothing_missing) is None
    half_covers = nothing_missing | {"missing_cover": 5}  # weight 3 of 16, half missing
    assert health.completeness_score(10, half_covers) == round(100 * (1 - 1.5 / 16))


# ------------------------------------------------------------------------ over HTTP


async def report(auth: httpx.AsyncClient) -> dict[str, Any]:
    response = await auth.get(HEALTH)
    assert response.status_code == 200, response.text
    return response.json()


def counts(body: dict[str, Any]) -> dict[str, int]:
    return {c["key"]: c["count"] for c in body["checks"]}


async def test_empty_library_has_no_score(auth: httpx.AsyncClient) -> None:
    body = await report(auth)
    assert body["total_books"] == 0
    assert body["score"] is None
    assert set(counts(body).values()) == {0}


async def test_small_library_counts_and_score(auth: httpx.AsyncClient) -> None:
    await small_library(auth)
    body = await report(auth)
    assert body["total_books"] == 4
    assert counts(body) == {
        "duplicates": 0,
        "invalid_barcode": 0,
        "barcode_clash": 0,
        "author_spelling": 0,
        "missing_cover": 4,
        "missing_barcode": 4,
        "missing_pages": 1,
        "missing_category": 1,
        "missing_language": 0,
        "missing_summary": 4,
        "missing_price": 1,
        "missing_publisher": 1,
        "missing_published": 4,
        "unrated_read": 0,
        "series_without_index": 0,
    }
    # weighted missing share: (3+3+1+1)/16 + (2+2+1+1)*0.25/16 -> 9.5 of 16 missing
    assert body["score"] == 41


async def test_check_examples_and_drill_filter_agree_with_the_count(
    auth: httpx.AsyncClient,
) -> None:
    await small_library(auth)
    body = await report(auth)
    pages = next(c for c in body["checks"] if c["key"] == "missing_pages")
    assert pages["examples"] == ["A3"]
    assert pages["severity"] == "info"
    drilled = await auth.post(BOOKS, json={"filter": pages["filter"]})
    assert [b["title"] for b in drilled.json()["items"]] == ["A3"]
    healthy = next(c for c in body["checks"] if c["key"] == "missing_language")
    assert healthy["examples"] == []


async def test_unrated_read_and_series_checks(auth: httpx.AsyncClient) -> None:
    await create_book(auth, title="Read no rating", read_status="read")
    await create_book(auth, title="Vol", series_name="S")
    await create_book(auth, title="Vol 2", series_name="S", series_index=2)
    body = await report(auth)
    assert counts(body)["unrated_read"] == 1
    assert counts(body)["series_without_index"] == 1


async def test_duplicates_are_reported_with_a_drillable_filter(auth: httpx.AsyncClient) -> None:
    await create_book(auth, title="The Hobbit", authors=["Tolkien"])
    await create_book(auth, title="Hobbit", authors=["tolkien"])
    await create_book(auth, title="Dune", authors=["Herbert"])
    body = await report(auth)
    dup = next(c for c in body["checks"] if c["key"] == "duplicates")
    assert dup["count"] == 2
    assert dup["severity"] == "critical"
    assert dup["examples"] == ["The Hobbit (x2)"]
    drilled = await auth.post(BOOKS, json={"filter": dup["filter"], "sort": "title"})
    assert sorted(b["title"] for b in drilled.json()["items"]) == ["Hobbit", "The Hobbit"]


async def test_barcode_and_author_checks(auth: httpx.AsyncClient, session: AsyncSession) -> None:
    await create_book(auth, title="Good", barcode="9780306406157")
    # the API refuses bad checksums, so legacy rows are planted straight into the table
    for title, code in (("Bad checksum", "9780306406158"), ("Typo", "9780306406167")):
        book = await create_book(auth, title=title)
        await set_dates(session, book["id"], barcode=code)
    await create_book(auth, title="T1", authors=["J.R.R. Tolkien"])
    await create_book(auth, title="T2", authors=["Tolkien, J.R.R."])
    await create_book(auth, title="Other", authors=["Neil Gaiman"])
    body = await report(auth)
    found = counts(body)
    assert found["invalid_barcode"] == 2  # ...158 and ...167 both fail the check digit
    assert found["barcode_clash"] == 3  # all three differ from each other by one digit
    assert found["author_spelling"] == 2
    spelling = next(c for c in body["checks"] if c["key"] == "author_spelling")
    assert spelling["filter"]["children"][0]["field"] == "author"
    assert spelling["examples"] == ["J.R.R. Tolkien / Tolkien, J.R.R."]
