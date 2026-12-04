"""Cataloguing tools against a fake web: lookups, add by barcode, batches, candidates, prices."""

import json
from typing import Any

from fastapi import FastAPI
from mcp import Client

from tests.conftest import ADMIN_PASSWORD, client_for
from tests.mcp.support import call, connect, payload, text_of
from tests.providers.support import ISBN, FakeWeb, fixture_json

OL = "https://openlibrary.org/api/books"
GB = "https://www.googleapis.com/books/v1/volumes"
SRU = "https://services.dnb.de/sru/dnb"
COVER = "https://covers.openlibrary.org/b/id/14935910-L.jpg"
FELLOWSHIP = "9780261103573"
HEALTH = "9783446234130"


def open_library(web: FakeWeb, code: str, file: str) -> None:
    web.on(OL, query={"bibkeys": f"ISBN:{code}"}, file=file)


def google_books(web: FakeWeb, title: str | None = None) -> None:
    body: Any = fixture_json("googlebooks_isbn_9780140449136.json")
    if title:
        for item in body["items"]:
            item["volumeInfo"]["title"] = title
    web.on(GB, json_body=body)


def crime(web: FakeWeb) -> None:
    open_library(web, ISBN, "openlibrary_data_9780140449136.json")


def failing_providers(web: FakeWeb) -> None:
    web.on(OL, status=500)
    web.on(GB, status=500)
    web.on(SRU, status=500)


async def add_one(client: Client, code: str = ISBN, **extras: Any) -> dict[str, Any]:
    return payload(await call(client, "add_book_by_barcode", barcode=code, **extras))


async def test_lookup_barcode_shows_candidates_without_adding(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    async with connect(app, token) as client:
        found = payload(await call(client, "lookup_barcode", barcode="0-14-044913-2"))
        total = payload(await call(client, "search_books"))["total"]
    assert found["code"] == ISBN
    assert found["merged"]["title"] == "Crime and punishment"
    assert found["results"][0]["provider"] == "openlibrary"
    assert "duplicate_book_id" not in found
    assert "add_book_by_barcode" in found["how_to_continue"]
    assert total == 0


async def test_lookup_barcode_flags_an_owned_barcode(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    async with connect(app, token) as client:
        added = await add_one(client)
        found = payload(await call(client, "lookup_barcode", barcode=ISBN))
    assert found["duplicate_book_id"] == added["book_id"]
    assert "already in the collection" in found["summary"]


async def test_lookup_barcode_with_a_bad_check_digit_is_an_actionable_error(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        result = await call(client, "lookup_barcode", barcode="9780140449135")
    assert result.is_error
    assert "check digit" in text_of(result).lower() or "barcode" in text_of(result).lower()


async def test_lookup_barcode_all_compares_providers(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    google_books(web)
    web.on(SRU, file="dnb_no_records.xml")
    async with connect(app, token) as client:
        found = payload(await call(client, "lookup_barcode", barcode=ISBN, provider="all"))
    assert {"openlibrary", "googlebooks"} <= {r["provider"] for r in found["results"]}
    assert found["merged"]["field_sources"]["title"] == "openlibrary"


async def test_lookup_text_ranks_candidates_for_add_from_candidate(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    web.on("https://openlibrary.org/search.json", file="openlibrary_search_crime.json")
    async with connect(app, token) as client:
        found = payload(
            await call(
                client,
                "lookup_text",
                title="Crime and Punishment",
                author="Dostoevsky",
                provider="openlibrary",
            )
        )
    candidates = found["results"][0]["candidates"]
    assert candidates and "title" in candidates[0]
    assert "add_book_from_candidate" in found["how_to_continue"]


async def test_add_book_by_barcode_creates_the_book_with_extras(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    async with connect(app, token) as client:
        added = await add_one(
            client, tags=["classic", "to-read"], read_status="unread", location="Shelf 3"
        )
        book = payload(await call(client, "get_book", book_id=added["book_id"]))["book"]
    assert added["status"] == "added"
    assert added["title"] == "Crime and punishment"
    assert book["barcode"] == ISBN
    assert book["tags"] == ["classic", "to-read"]
    assert book["location"] == "Shelf 3"
    assert book["publisher"] == "Penguin"


async def test_adding_the_same_barcode_again_reports_a_duplicate_and_adds_nothing(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    async with connect(app, token) as client:
        first = await add_one(client)
        second = await add_one(client)
        total = payload(await call(client, "search_books"))["total"]
    assert second["status"] == "duplicate"
    assert second["book_id"] == first["book_id"]
    assert "get_book" in second["how_to_continue"]
    assert total == 1


async def test_a_duplicate_is_detected_before_any_provider_is_asked(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    async with connect(app, token) as client:
        await add_one(client)
        calls_before = len(web.requests)
        await add_one(client)
    assert len(web.requests) == calls_before


async def test_unknown_barcode_is_not_found_with_next_steps(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    web.on(OL, json_body={})
    web.on(GB, json_body={"kind": "books#volumes", "totalItems": 0})
    web.on(SRU, file="dnb_no_records.xml")
    async with connect(app, token) as client:
        result = await add_one(client, "9780306406157")
    assert result["status"] == "not_found"
    assert "lookup_text" in result["how_to_continue"]
    assert "book_id" not in result


async def test_disagreeing_providers_are_ambiguous_and_nothing_is_created(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    google_books(web, title="A Completely Different Book")
    web.on(SRU, file="dnb_no_records.xml")
    async with connect(app, token) as client:
        result = await add_one(client, provider="all")
        total = payload(await call(client, "search_books"))["total"]
    assert result["status"] == "ambiguous"
    assert {c["title"] for c in result["candidates"]} == {
        "Crime and punishment",
        "A Completely Different Book",
    }
    assert "add_book_from_candidate" in result["how_to_continue"]
    assert total == 0


async def test_agreeing_providers_create_the_merged_book(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    google_books(web)
    web.on(SRU, file="dnb_no_records.xml")
    async with connect(app, token) as client:
        result = await add_one(client, provider="all")
    assert result["status"] == "added"


async def test_the_ambiguous_candidate_can_then_be_added_explicitly(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    google_books(web, title="Other Edition")
    web.on(SRU, file="dnb_no_records.xml")
    async with connect(app, token) as client:
        ambiguous = await add_one(client, provider="all")
        chosen = next(c for c in ambiguous["candidates"] if c["title"] == "Other Edition")
        added = payload(
            await call(client, "add_book_from_candidate", candidate=chosen, tags=["picked"])
        )
        book = payload(await call(client, "get_book", book_id=added["book_id"]))["book"]
    assert added["status"] == "added"
    assert book["title"] == "Other Edition"
    assert book["tags"] == ["picked"]


async def test_an_invalid_code_is_an_error_naming_the_fix(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        result = await call(client, "add_book_by_barcode", barcode="12345")
    assert result.is_error
    assert "ISBN" in text_of(result)


async def test_all_providers_failing_is_an_error_with_a_manual_fallback(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    failing_providers(web)
    async with connect(app, token) as client:
        result = await call(client, "add_book_by_barcode", barcode=ISBN)
    assert result.is_error
    assert "add_book" in text_of(result)


async def test_batch_reports_each_code_and_partial_failure_does_not_stop_the_rest(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    open_library(web, FELLOWSHIP, "openlibrary_data_9780261103573.json")
    web.on(GB, json_body={"kind": "books#volumes", "totalItems": 0})
    web.on(SRU, file="dnb_no_records.xml")
    codes = [ISBN, "12345", FELLOWSHIP, "9780306406157", ISBN]
    async with connect(app, token) as client:
        await add_one(client, FELLOWSHIP)  # already owned
        result = payload(await call(client, "batch_add_books_by_barcode", barcodes=codes))
        total = payload(await call(client, "search_books"))["total"]
    by_code = {r["barcode"]: r["status"] for r in result["results"]}
    assert by_code == {
        ISBN: "added",
        "12345": "invalid",
        FELLOWSHIP: "duplicate",
        "9780306406157": "not_found",
    }
    assert result["counts"] == {"added": 1, "invalid": 1, "duplicate": 1, "not_found": 1}
    assert total == 2  # the repeated code was processed once


async def test_batch_extras_apply_to_every_added_book(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    open_library(web, FELLOWSHIP, "openlibrary_data_9780261103573.json")
    async with connect(app, token) as client:
        await call(client, "batch_add_books_by_barcode", barcodes=[ISBN, FELLOWSHIP], tags=["haul"])
        found = payload(await call(client, "search_books", tag="haul"))
    assert found["total"] == 2


async def test_batch_survives_a_failing_cover_and_is_safe_to_repeat(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    crime(web)
    web.on(COVER, status=404)
    async with connect(app, token) as client:
        first = payload(await call(client, "batch_add_books_by_barcode", barcodes=[ISBN]))
        again = payload(await call(client, "batch_add_books_by_barcode", barcodes=[ISBN]))
    assert first["counts"] == {"added": 1}
    assert again["counts"] == {"duplicate": 1}


async def test_batch_rejects_more_than_fifty_codes(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        result = await call(client, "batch_add_books_by_barcode", barcodes=["1"] * 51)
    assert result.is_error


async def test_candidate_for_an_owned_barcode_is_a_duplicate(app: FastAPI, token: str) -> None:
    candidate = {"title": "Crime", "provider": "manual", "barcode": ISBN, "authors": ["A"]}
    async with connect(app, token) as client:
        first = payload(await call(client, "add_book_from_candidate", candidate=candidate))
        second = payload(await call(client, "add_book_from_candidate", candidate=candidate))
    assert first["status"] == "added"
    assert second["status"] == "duplicate"
    assert second["book_id"] == first["book_id"]


async def test_list_providers_shows_status_but_never_secrets(app: FastAPI, token: str) -> None:
    async with client_for(app) as owner:
        await owner.post("/api/v1/auth/login", json={"password": ADMIN_PASSWORD})
        await owner.put(
            "/api/v1/providers/isbndb", json={"enabled": True, "config": {"api_key": "TOPSECRET"}}
        )
    async with connect(app, token) as client:
        found = payload(await call(client, "list_providers"))
    by_key = {p["key"]: p for p in found["providers"]}
    assert {"openlibrary", "googlebooks", "dnb", "isbndb"} <= set(by_key)
    assert by_key["isbndb"]["enabled"] is True
    assert "TOPSECRET" not in json.dumps(found)


async def test_refresh_live_price_updates_the_book(app: FastAPI, token: str, web: FakeWeb) -> None:
    web.on(GB, file="googlebooks_for_sale_9780140449136.json")
    async with connect(app, token) as client:
        book = payload(await call(client, "add_book", title="Crime", barcode=ISBN))["book"]
        refreshed = payload(await call(client, "refresh_live_price", book_id=book["id"]))
        fetched = payload(await call(client, "get_book", book_id=book["id"]))["book"]
    assert refreshed["live"]["live_price"] is not None
    assert fetched["live_price"] == refreshed["live"]["live_price"]


async def test_refresh_live_price_needs_a_barcode_and_says_so(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        book = payload(await call(client, "add_book", title="No code"))["book"]
        result = await call(client, "refresh_live_price", book_id=book["id"])
    assert result.is_error
    assert "barcode" in text_of(result)
