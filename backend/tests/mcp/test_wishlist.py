"""Wishlist tools: list, add, update, remove (with confirmation), mark as bought. Owner-only."""

import uuid
from typing import Any

import pytest
from fastapi import FastAPI
from mcp import Client

from tests.helpers import ean13, png_bytes
from tests.mcp.conftest import AppFactory, new_token
from tests.mcp.support import call, connect, expect_error, payload, text_of
from tests.providers.support import FakeWeb

DUNE = ean13("978044117271")
HOBBIT = ean13("978026110221")
COVER = "https://img.example.org/wish.png"
WISHLIST_TOOLS = (
    "list_wishlist",
    "add_to_wishlist",
    "update_wishlist_item",
    "remove_from_wishlist",
    "mark_wishlist_item_bought",
)


async def wish(client: Client, **fields: Any) -> dict[str, Any]:
    return payload(await call(client, "add_to_wishlist", **fields))["item"]


async def test_the_wishlist_tools_are_discoverable_with_honest_hints(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        tools = {tool.name: tool for tool in (await client.list_tools()).tools}
    hints = {}
    for name in WISHLIST_TOOLS:
        annotations = tools[name].annotations
        assert annotations is not None, name
        hints[name] = annotations
    assert hints["list_wishlist"].read_only_hint is True
    assert hints["remove_from_wishlist"].destructive_hint is True
    assert hints["add_to_wishlist"].read_only_hint is False
    assert hints["mark_wishlist_item_bought"].idempotent_hint is False
    for name in WISHLIST_TOOLS:
        assert "wish" in (tools[name].description or "").lower(), name


async def test_add_then_list_most_wanted_first(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        low = await wish(client, title="Low", priority="low")
        high = await wish(
            client,
            title="Dune",
            authors=["Frank Herbert"],
            barcode="978-0-441-17271-9",
            priority="high",
            target_price=12.5,
            target_currency="eur",
            notes="the sandworm cover",
        )
        listed = await call(client, "list_wishlist")
    data = payload(listed)
    assert [item["title"] for item in data["items"]] == ["Dune", "Low"]
    assert data["total"] == 2
    assert high["barcode"] == DUNE and high["target_currency"] == "EUR"
    assert high["target_price"] == 12.5 and high["priority"] == "high"
    assert low["priority"] == "low"
    assert text_of(listed).startswith("2 wished books")


async def test_list_shows_items_that_are_owned_meanwhile(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        item = await wish(client, title="Dune", barcode=DUNE)
        book = payload(await call(client, "add_book", title="Dune", barcode=DUNE))["book"]
        listed = await call(client, "list_wishlist")
    (row,) = payload(listed)["items"]
    assert row["id"] == item["id"]
    assert row["owned_book_id"] == book["id"]
    assert "owned" in payload(listed)["summary"]


async def test_add_downloads_a_cover(app: FastAPI, token: str, web: FakeWeb) -> None:
    web.on(COVER, content=png_bytes(), headers={"content-type": "image/png"})
    async with connect(app, token) as client:
        item = await wish(client, title="Covered", cover_url=COVER)
    assert item["has_cover"] is True
    assert item["cover_path"].startswith("/api/v1/images/")


async def test_an_owned_barcode_is_refused_with_the_book_id_and_next_step(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        book = payload(await call(client, "add_book", title="The Hobbit", barcode=HOBBIT))["book"]
        result = await call(client, "add_to_wishlist", title="The Hobbit", barcode=HOBBIT)
        listed = payload(await call(client, "list_wishlist"))
    assert result.is_error
    assert book["id"] in text_of(result)
    assert "get_book" in text_of(result)
    assert listed["total"] == 0


async def test_a_wished_barcode_is_refused_with_the_item_id_and_next_step(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        first = await wish(client, title="Dune", barcode=DUNE)
        result = await call(client, "add_to_wishlist", title="Dune again", barcode=DUNE)
        other = await wish(client, title="Other")
        clash = await call(client, "update_wishlist_item", item_id=other["id"], barcode=DUNE)
    for refused in (result, clash):
        assert refused.is_error
        assert first["id"] in text_of(refused)
        assert "update_wishlist_item" in text_of(refused)


async def test_update_changes_given_fields_and_clear_fields_empties(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        item = await wish(client, title="x", notes="market", target_price=10, target_currency="EUR")
        updated = payload(
            await call(
                client,
                "update_wishlist_item",
                item_id=item["id"],
                priority="high",
                clear_fields=["notes", "target_price"],
            )
        )["item"]
        nothing = await call(client, "update_wishlist_item", item_id=item["id"])
    assert updated["priority"] == "high"
    assert "notes" not in updated and "target_price" not in updated
    assert updated["target_currency"] == "EUR"
    assert nothing.is_error and "clear_fields" in text_of(nothing)


async def test_unknown_and_malformed_ids_point_to_list_wishlist(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        missing = await call(client, "update_wishlist_item", item_id=str(uuid.uuid4()), notes="x")
        garbage = await call(client, "remove_from_wishlist", item_id="nope", confirm=True)
    for result in (missing, garbage):
        assert result.is_error and "list_wishlist" in text_of(result)


async def test_remove_previews_unless_confirmed(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        item = await wish(client, title="Maybe not")
        preview = payload(await call(client, "remove_from_wishlist", item_id=item["id"]))
        kept = payload(await call(client, "list_wishlist"))["total"]
        done = payload(await call(client, "remove_from_wishlist", item_id=item["id"], confirm=True))
        left = payload(await call(client, "list_wishlist"))["total"]
    assert preview["removed"] is False and preview["confirm_required"] is True
    assert preview["would_remove"]["title"] == "Maybe not"
    assert "confirm=true" in preview["summary"]
    assert kept == 1
    assert done["removed"] is True and left == 0


async def test_mark_bought_creates_the_book_and_drops_the_wish(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        item = await wish(client, title="Dune", authors=["Frank Herbert"], barcode=DUNE)
        bought = payload(
            await call(
                client,
                "mark_wishlist_item_bought",
                item_id=item["id"],
                buy_price=9.5,
                buy_currency="EUR",
                buy_date="2026-12-01",
                bought_at="Hugendubel",
            )
        )
        book = payload(await call(client, "get_book", book_id=bought["book_id"]))["book"]
        left = payload(await call(client, "list_wishlist"))["total"]
    assert bought["book"]["id"] == bought["book_id"]
    assert (book["title"], book["barcode"], book["buy_price"]) == ("Dune", DUNE, 9.5)
    assert (book["buy_date"], book["bought_at"]) == ("2026-12-01", "Hugendubel")
    assert left == 0


async def test_mark_bought_of_a_barcode_owned_meanwhile_explains_and_keeps_the_wish(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        item = await wish(client, title="Dune", barcode=DUNE)
        book = payload(await call(client, "add_book", title="Dune", barcode=DUNE))["book"]
        result = await call(client, "mark_wishlist_item_bought", item_id=item["id"])
        left = payload(await call(client, "list_wishlist"))["total"]
    assert result.is_error
    message = text_of(result)
    assert book["id"] in message and "remove_from_wishlist" in message
    assert left == 1


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("list_wishlist", {}),
        ("add_to_wishlist", {"title": "Nope"}),
        ("update_wishlist_item", {"item_id": str(uuid.uuid4()), "notes": "x"}),
        ("remove_from_wishlist", {"item_id": str(uuid.uuid4()), "confirm": True}),
        ("mark_wishlist_item_bought", {"item_id": str(uuid.uuid4())}),
    ],
)
async def test_open_mode_visitors_cannot_use_any_wishlist_tool(
    make_app: AppFactory, name: str, arguments: dict[str, Any]
) -> None:
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        error = await expect_error(call(client, name, **arguments))
    assert error.error.code == -32001
    assert name in error.error.message
    assert "API token" in error.error.message


async def test_open_mode_token_holder_uses_the_wishlist(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app:
        _, plaintext = await new_token(app)
        async with connect(app, plaintext) as client:
            await wish(client, title="Allowed")
            listed = payload(await call(client, "list_wishlist"))
    assert listed["total"] == 1
