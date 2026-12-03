"""What an anonymous visitor may see: the owner's private data stays behind the login.

The collection is public to read, but purchase data, notes, shelf location, loans and the digital
copies are the owner's. They are redacted in every book payload, cannot be reached through search,
filters or sorts, and the file routes need the owner (cookie or bearer token).
"""

import uuid
from datetime import UTC, datetime
from decimal import Decimal
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models.enums import Availability
from booklib.services import price_history
from tests.helpers import create_book, ean13

API = "/api/v1"
BOOKS = f"{API}/books"
PRIVATE_TEXT = ("gift from Anna", "Attic box 3", "Bob", "Hugendubel")
REDACTED_TO_NULL = ("buy_price", "buy_date", "bought_at", "notes", "lent_to", "location")
BARCODE = ean13("978000000001")


@pytest.fixture
async def secret(auth: httpx.AsyncClient, session: AsyncSession) -> dict[str, Any]:
    """One book with every private field set, a digital copy and a live price history."""
    book = await create_book(
        auth,
        title="Secret Dune",
        authors=["Frank Herbert"],
        barcode=BARCODE,
        condition="good",
        buy_price=12.5,
        buy_currency="EUR",
        buy_date="2024-05-01",
        bought_at="Hugendubel",
        notes="gift from Anna",
        lent_to="Bob",
        location="Attic box 3",
        tags=["scifi"],
    )
    uploaded = await auth.post(f"{BOOKS}/{book['id']}/files", files={"file": ("a.txt", b"hello")})
    assert uploaded.status_code == 201
    await price_history.record_price(
        session,
        uuid.UUID(book["id"]),
        price=Decimal("9.50"),
        currency="EUR",
        availability=Availability.in_stock,
        source="amazon",
        checked_at=datetime.now(UTC),
    )
    return {**book, "file_id": uploaded.json()["id"]}


def assert_redacted(book: dict[str, Any]) -> None:
    for field in REDACTED_TO_NULL:
        if field in book:
            assert book[field] is None, field
    assert book["has_file"] is False
    if "files" in book:
        assert book["files"] == []


async def test_the_owner_sees_everything(auth: httpx.AsyncClient, secret: dict[str, Any]) -> None:
    book = (await auth.get(f"{BOOKS}/{secret['id']}")).json()
    assert book["buy_price"] == 12.5
    assert (book["buy_date"], book["bought_at"]) == ("2024-05-01", "Hugendubel")
    assert (book["notes"], book["lent_to"], book["location"]) == (
        "gift from Anna",
        "Bob",
        "Attic box 3",
    )
    assert book["has_file"] is True and len(book["files"]) == 1
    listed = (await auth.get(BOOKS)).json()["items"][0]
    assert listed["buy_price"] == 12.5 and listed["has_file"] is True


async def test_a_bearer_token_is_the_owner_too(
    anonymous: httpx.AsyncClient, secret: dict[str, Any], auth: httpx.AsyncClient
) -> None:
    created = (await auth.post(f"{API}/tokens", json={"name": "agent"})).json()
    headers = {"Authorization": f"Bearer {created['token']}"}
    book = (await anonymous.get(f"{BOOKS}/{secret['id']}", headers=headers)).json()
    assert book["notes"] == "gift from Anna"
    assert (
        await anonymous.get(f"{API}/files/{secret['file_id']}", headers=headers)
    ).status_code == 200


async def test_a_visitor_gets_a_redacted_detail_but_keeps_the_public_facts(
    anonymous: httpx.AsyncClient, secret: dict[str, Any]
) -> None:
    book = (await anonymous.get(f"{BOOKS}/{secret['id']}")).json()
    assert_redacted(book)
    assert book["condition"] == "good"
    assert book["buy_currency"] == "EUR"
    assert book["live_price"] == 9.5
    assert len(book["price_history"]) == 1
    assert book["title"] == "Secret Dune" and book["tags"] == ["scifi"]
    assert not any(text in str(book) for text in PRIVATE_TEXT)


async def test_a_visitor_gets_a_redacted_book_by_barcode(
    anonymous: httpx.AsyncClient, secret: dict[str, Any]
) -> None:
    book = (await anonymous.get(f"{BOOKS}/by-barcode/{BARCODE}")).json()
    assert_redacted(book)
    assert book["condition"] == "good"


async def test_a_visitor_gets_redacted_list_items(
    anonymous: httpx.AsyncClient, secret: dict[str, Any]
) -> None:
    item = (await anonymous.get(BOOKS)).json()["items"][0]
    assert_redacted(item)
    assert item["buy_currency"] == "EUR" and item["condition"] == "good"
    assert item["live_price"] == 9.5


async def test_an_invalid_session_cookie_or_token_is_a_visitor(
    anonymous: httpx.AsyncClient, secret: dict[str, Any]
) -> None:
    anonymous.cookies.set("codex_session", "forged.value")
    assert_redacted((await anonymous.get(f"{BOOKS}/{secret['id']}")).json())


@pytest.mark.parametrize(
    "params",
    [
        {"has_file": "true"},
        {"has_file": "false"},
        {"price_min": "1"},
        {"price_max": "100"},
        {"sort": "price"},
        {"sort": "-price"},
    ],
)
async def test_a_visitor_cannot_filter_or_sort_by_private_fields(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, secret: dict[str, Any], params: dict
) -> None:
    refused = await anonymous.get(BOOKS, params=params)
    assert refused.status_code == 403
    error = refused.json()["error"]
    assert error["code"] == "owner_only"
    assert "log in" in error["message"].lower()
    assert (await auth.get(BOOKS, params=params)).status_code == 200  # the owner may


@pytest.mark.parametrize("needle", ["Anna", "Attic", "Bob", "Hugendubel", "gift"])
async def test_free_text_search_never_matches_private_fields(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, secret: dict[str, Any], needle: str
) -> None:
    for http in (anonymous, auth):  # a guarantee of the search itself, not only a visitor rule
        assert (await http.get(BOOKS, params={"q": needle})).json()["total"] == 0
    assert (await anonymous.get(BOOKS, params={"q": "Herbert"})).json()["total"] == 1


async def test_facets_reveal_no_private_value(
    anonymous: httpx.AsyncClient, secret: dict[str, Any]
) -> None:
    facets = (await anonymous.get(f"{API}/facets")).json()
    assert set(facets) == {"tags", "categories", "authors", "languages", "publishers"}
    assert not any(text in str(facets) for text in PRIVATE_TEXT)


async def test_file_routes_are_owner_only(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient, secret: dict[str, Any]
) -> None:
    file_id, book_id = secret["file_id"], secret["id"]
    routes = [
        ("GET", f"{API}/files/{file_id}"),
        ("HEAD", f"{API}/files/{file_id}"),
        ("GET", f"{API}/files/{file_id}/text"),
        ("GET", f"{BOOKS}/{book_id}/files"),
    ]
    for method, url in routes:
        visitor = await anonymous.request(method, url)
        assert visitor.status_code == 401, (method, url)
        owner = await auth.request(method, url)
        assert owner.status_code == 200, (method, url)
    denied = (await anonymous.get(f"{API}/files/{file_id}")).json()["error"]
    assert denied["code"] == "unauthorized"
