"""Book tools: search, get, add, update, delete (with confirmation), status and rating."""

import uuid
from datetime import date
from typing import Any

import httpx
import pytest
from fastapi import FastAPI
from mcp import Client

from tests.helpers import LIBRARY, ean13, epub_bytes, png_bytes
from tests.mcp.support import call, connect, payload, text_of
from tests.providers.support import FakeWeb


async def add(client: Client, **fields: Any) -> dict[str, Any]:
    return payload(await call(client, "add_book", **fields))["book"]


async def seed(client: Client) -> dict[str, str]:
    """The sample library, created through the tool; returns ids by title."""
    ids = {}
    for book in LIBRARY:
        fields = {k: v for k, v in book.items() if k != "rating"}
        ids[book["title"]] = (await add(client, **fields))["id"]
    return ids


async def test_search_returns_compact_rows_with_pagination(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        await seed(client)
        first = payload(await call(client, "search_books", limit=3))
        assert first["total"] == len(LIBRARY)
        assert len(first["items"]) == 3
        assert first["next_offset"] == 3
        last = payload(await call(client, "search_books", limit=100, offset=3))
        assert "next_offset" not in last
    row = first["items"][0]
    assert {"id", "title", "authors", "read_status"} <= set(row)
    assert "summary" not in row  # compact: no long text


async def test_search_filters_unread_by_one_author_and_accepts_single_values(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        await seed(client)
        result = payload(
            await call(client, "search_books", author="William Gibson", read_status="unread")
        )
        listed = payload(await call(client, "search_books", read_status=["unread", "reading"]))
    assert [item["title"] for item in result["items"]] == ["Neuromancer"]
    assert listed["total"] == 3


async def test_search_free_text_finds_partial_author_names(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        await seed(client)
        result = payload(await call(client, "search_books", query="Pratchett"))
    assert [item["title"] for item in result["items"]] == ["Good Omens"]


async def test_search_with_an_advanced_filter_tree(app: FastAPI, token: str) -> None:
    tree = {"op": "and", "children": [{"field": "language", "op": "eq", "value": "de"}]}
    async with connect(app, token) as client:
        await seed(client)
        result = payload(await call(client, "search_books", filter=tree))
    assert [item["title"] for item in result["items"]] == ["Die Verwandlung"]


async def test_an_empty_search_explains_how_to_continue(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        result = await call(client, "search_books", query="zzzzqqq")
    assert payload(result)["items"] == []
    assert "list_facets" in text_of(result)


async def test_text_content_is_the_summary_line_plus_compact_json(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        await add(client, title="Dune")
        text = text_of(await call(client, "search_books"))
    summary, body = text.split("\n", 1)
    assert summary.startswith("1 books match")
    assert body.startswith('{"total":1')  # compact separators, no padding


async def test_add_book_returns_the_stored_record(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        book = await add(
            client, title="Dune", authors=["Frank Herbert"], tags=["scifi"], page_count=612
        )
        fetched = payload(await call(client, "get_book", book_id=book["id"]))["book"]
    assert fetched["title"] == "Dune"
    assert fetched["tags"] == ["scifi"]
    assert fetched["page_count"] == 612


async def test_add_book_needs_a_title_and_says_so(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        result = await call(client, "add_book", authors=["Nobody"])
    assert result.is_error
    assert "title" in text_of(result)


async def test_adding_an_existing_barcode_names_the_existing_book(app: FastAPI, token: str) -> None:
    code = ean13("978014044913")
    async with connect(app, token) as client:
        first = await add(client, title="Crime and Punishment", barcode=code)
        result = await call(client, "add_book", title="Again", barcode=code)
    assert result.is_error
    assert first["id"] in text_of(result)


async def test_get_book_by_barcode_and_not_found_hints(app: FastAPI, token: str) -> None:
    code = ean13("978014044913")
    async with connect(app, token) as client:
        book = await add(client, title="Found by code", barcode=code)
        by_code = payload(await call(client, "get_book", barcode=code))["book"]
        missing = await call(client, "get_book", book_id=str(uuid.uuid4()))
        neither = await call(client, "get_book")
        garbage = await call(client, "get_book", book_id="not-a-uuid")
    assert by_code["id"] == book["id"]
    assert missing.is_error and "search_books" in text_of(missing)
    assert neither.is_error and "exactly one" in text_of(neither)
    assert garbage.is_error and "search_books" in text_of(garbage)


async def test_update_changes_only_given_fields_and_clear_fields_empties(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Old", publisher="Ace", location="Shelf 1", page_count=100)
        updated = payload(
            await call(
                client, "update_book", book_id=book["id"], title="New", clear_fields=["location"]
            )
        )["book"]
    assert updated["title"] == "New"
    assert updated["publisher"] == "Ace"
    assert "location" not in updated


async def test_clear_fields_can_remove_the_cover_that_cover_url_set(
    app: FastAPI, token: str, web: FakeWeb
) -> None:
    web.on(
        "https://img.example.org/c.png", content=png_bytes(), headers={"content-type": "image/png"}
    )
    async with connect(app, token) as client:
        book = await add(client, title="Covered", cover_url="https://img.example.org/c.png")
        cleared = payload(
            await call(client, "update_book", book_id=book["id"], clear_fields=["cover_url"])
        )["book"]
    assert book["has_cover"] is True
    assert cleared["has_cover"] is False


async def test_dimensions_are_flat_millimetre_fields_and_come_back_as_one_object(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Sized", height_mm=198, width_mm=129, thickness_mm=30.5)
        fetched = payload(await call(client, "get_book", book_id=book["id"]))["book"]
    expected = {"height_mm": 198.0, "width_mm": 129.0, "thickness_mm": 30.5}
    assert book["dimensions"] == expected
    assert fetched["dimensions"] == expected


async def test_updating_one_dimension_keeps_the_others_and_clear_fields_removes_one(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Sized", height_mm=198, width_mm=129, thickness_mm=30)
        taller = payload(await call(client, "update_book", book_id=book["id"], height_mm=210))
        thinner = payload(
            await call(client, "update_book", book_id=book["id"], clear_fields=["thickness_mm"])
        )
        none_left = payload(
            await call(
                client,
                "update_book",
                book_id=book["id"],
                clear_fields=["height_mm", "width_mm"],
            )
        )
    assert taller["book"]["dimensions"] == {
        "height_mm": 210.0,
        "width_mm": 129.0,
        "thickness_mm": 30.0,
    }
    assert thinner["book"]["dimensions"] == {"height_mm": 210.0, "width_mm": 129.0}
    assert "dimensions" not in none_left["book"]


async def test_an_implausible_dimension_is_refused_with_the_field_named(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        result = await call(client, "add_book", title="Huge", height_mm=2500)
    assert result.is_error
    assert "height_mm" in text_of(result)


async def test_update_without_any_field_is_an_actionable_error(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Same")
        result = await call(client, "update_book", book_id=book["id"])
    assert result.is_error
    assert "clear_fields" in text_of(result)


async def test_delete_without_confirm_only_previews(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Keep me")
        preview = await call(client, "delete_book", book_id=book["id"])
        still_there = payload(await call(client, "search_books"))["total"]
    data = payload(preview)
    assert data["deleted"] is False
    assert data["confirm_required"] is True
    assert data["would_delete"]["title"] == "Keep me"
    assert "confirm=true" in data["summary"]
    assert still_there == 1


async def test_delete_with_confirm_removes_the_book(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Remove me")
        done = payload(await call(client, "delete_book", book_id=book["id"], confirm=True))
        total = payload(await call(client, "search_books"))["total"]
        again = await call(client, "delete_book", book_id=book["id"], confirm=True)
    assert done["deleted"] is True
    assert total == 0
    assert again.is_error and "search_books" in text_of(again)


@pytest.mark.parametrize(
    ("status", "date_key"),
    [("reading", "started_date"), ("read", "read_date")],
)
async def test_set_reading_status_stamps_today_by_default(
    app: FastAPI, token: str, status: str, date_key: str
) -> None:
    async with connect(app, token) as client:
        book = await add(client, title="Status")
        # Read around the call, not once at import: a run that crosses midnight stamps tomorrow.
        before = date.today().isoformat()
        result = payload(
            await call(client, "set_reading_status", book_id=book["id"], status=status)
        )
        after = date.today().isoformat()
    assert result["read_status"] == status
    assert before <= result[date_key] <= after


async def test_marking_read_keeps_the_start_date_and_unread_clears_both(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        bid = (await add(client, title="Dates"))["id"]
        await call(
            client, "set_reading_status", book_id=bid, status="reading", started_date="2026-01-02"
        )
        read = payload(
            await call(
                client, "set_reading_status", book_id=bid, status="read", read_date="2026-02-03"
            )
        )
        cleared = payload(await call(client, "set_reading_status", book_id=bid, status="unread"))
    assert (read["started_date"], read["read_date"]) == ("2026-01-02", "2026-02-03")
    assert "started_date" not in cleared and "read_date" not in cleared


async def test_rate_and_unrate_a_book(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        bid = (await add(client, title="Rated"))["id"]
        rated = payload(await call(client, "rate_book", book_id=bid, rating=4.5))
        cleared = payload(await call(client, "rate_book", book_id=bid, rating=None))
        too_high = await call(client, "rate_book", book_id=bid, rating=9)
    assert rated["rating"] == 4.5
    assert "rating" not in cleared
    assert too_high.is_error


async def test_delete_preview_names_the_digital_copies_that_would_go(
    app: FastAPI, token: str, library: dict[str, dict[str, Any]], auth: httpx.AsyncClient
) -> None:
    book_id = library["Dune"]["id"]
    uploaded = await auth.post(
        f"/api/v1/books/{book_id}/files", files={"file": ("dune.epub", epub_bytes())}
    )
    assert uploaded.status_code == 201, uploaded.text
    async with connect(app, token) as client:
        preview = payload(await call(client, "delete_book", book_id=book_id))
    assert preview["digital_files"] == ["dune.epub"]
    assert "1 digital file" in preview["summary"]
