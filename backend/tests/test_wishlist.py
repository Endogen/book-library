"""Wishlist: books the owner wants but does not own yet (owner-only, apart from the collection)."""

from typing import Any

import httpx
import pytest

from tests.helpers import create_book, ean13, png_bytes

API = "/api/v1/wishlist"
DUNE = ean13("978044117271")
HOBBIT = ean13("978026110221")


async def wish(http: httpx.AsyncClient, **fields: Any) -> dict[str, Any]:
    fields.setdefault("title", "Untitled wish")
    response = await http.post(API, json=fields)
    assert response.status_code == 201, response.text
    return response.json()


async def test_every_wishlist_route_is_owner_only(anonymous: httpx.AsyncClient) -> None:
    some_id = "00000000-0000-0000-0000-000000000000"
    calls: list[tuple[str, str, dict[str, Any]]] = [
        ("GET", API, {}),
        ("POST", API, {"json": {"title": "x"}}),
        ("GET", f"{API}/{some_id}", {}),
        ("PATCH", f"{API}/{some_id}", {"json": {"notes": "x"}}),
        ("DELETE", f"{API}/{some_id}", {}),
        ("POST", f"{API}/{some_id}/acquire", {"json": {}}),
        ("POST", f"{API}/{some_id}/live/refresh", {}),
        ("GET", f"{API}/matches", {"params": {"title": "x"}}),
    ]
    for method, url, kwargs in calls:
        response = await anonymous.request(method, url, **kwargs)
        assert response.status_code == 401, (method, url, response.status_code)


async def test_add_with_defaults_and_read_back(auth: httpx.AsyncClient) -> None:
    item = await wish(auth, title="  Dune ", authors=["Frank Herbert"], barcode="978-0-441-17271-9")
    assert item["title"] == "Dune"
    assert item["barcode"] == DUNE
    assert item["isbn10"] == "0441172717"
    assert item["priority"] == "medium"
    assert item["owned_book_id"] is None
    assert item["target_price"] is None
    assert (await auth.get(f"{API}/{item['id']}")).json()["title"] == "Dune"


async def test_list_orders_by_priority_then_newest(auth: httpx.AsyncClient) -> None:
    await wish(auth, title="Low", priority="low")
    await wish(auth, title="Medium 1")
    await wish(auth, title="High", priority="high")
    await wish(auth, title="Medium 2")
    page = (await auth.get(API)).json()
    assert [i["title"] for i in page["items"]] == ["High", "Medium 2", "Medium 1", "Low"]
    assert page["total"] == 4


async def test_money_fields_are_json_numbers(auth: httpx.AsyncClient) -> None:
    item = await wish(
        auth,
        title="x",
        target_price="12.50",
        target_currency="eur",
        list_price=18,
        list_currency="EUR",
    )
    assert item["target_price"] == 12.5
    assert item["target_currency"] == "EUR"
    assert item["list_price"] == 18.0


async def test_an_owned_barcode_cannot_be_wished(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="The Hobbit", barcode=HOBBIT)
    response = await auth.post(API, json={"title": "The Hobbit", "barcode": HOBBIT})
    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "already_owned"
    assert error["details"]["book_id"] == book["id"]


async def test_a_barcode_is_wished_only_once(auth: httpx.AsyncClient) -> None:
    first = await wish(auth, title="Dune", barcode=DUNE)
    response = await auth.post(API, json={"title": "Dune again", "barcode": DUNE})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "already_wished"
    assert response.json()["error"]["details"]["item_id"] == first["id"]
    other = await wish(auth, title="Other")
    clash = await auth.patch(f"{API}/{other['id']}", json={"barcode": DUNE})
    assert clash.status_code == 409
    assert clash.json()["error"]["code"] == "already_wished"


async def test_an_item_that_became_owned_says_so(auth: httpx.AsyncClient) -> None:
    by_code = await wish(auth, title="Dune", barcode=DUNE)
    by_title = await wish(auth, title="The Name of the Rose", authors=["Umberto Eco"])
    owned_code = await create_book(auth, title="Dune", barcode=DUNE)
    owned_title = await create_book(auth, title="the name of the rose", authors=["UMBERTO ECO"])
    items = {i["id"]: i for i in (await auth.get(API)).json()["items"]}
    assert items[by_code["id"]]["owned_book_id"] == owned_code["id"]
    assert items[by_title["id"]]["owned_book_id"] == owned_title["id"]


async def test_matches_find_owned_and_wished_books(auth: httpx.AsyncClient) -> None:
    owned = await create_book(auth, title="Dune", authors=["Frank Herbert"], barcode=DUNE)
    wished = await wish(auth, title="Emma", authors=["Jane Austen"])
    by_code = (await auth.get(f"{API}/matches", params={"barcode": DUNE})).json()
    assert [b["id"] for b in by_code["owned"]] == [owned["id"]]
    by_title = await auth.get(f"{API}/matches", params={"title": "DÜNE", "author": "frank herbert"})
    assert [b["id"] for b in by_title.json()["owned"]] == [owned["id"]]  # case and accents fold
    other_author = await auth.get(f"{API}/matches", params={"title": "Dune", "author": "Someone"})
    assert other_author.json()["owned"] == []
    emma = (
        await auth.get(f"{API}/matches", params={"title": " emma ", "author": "Jane Austen"})
    ).json()
    assert [w["id"] for w in emma["wished"]] == [wished["id"]]
    assert emma["owned"] == []


async def test_patch_and_clear(auth: httpx.AsyncClient) -> None:
    item = await wish(
        auth, title="x", notes="ask at the market", target_price=10, target_currency="EUR"
    )
    changed = await auth.patch(
        f"{API}/{item['id']}", json={"priority": "high", "notes": None, "target_price": None}
    )
    assert changed.status_code == 200, changed.text
    body = changed.json()
    assert (body["priority"], body["notes"], body["target_price"]) == ("high", None, None)
    assert body["target_currency"] == "EUR"
    assert (await auth.patch(f"{API}/{item['id']}", json={"title": None})).status_code == 422
    assert (await auth.patch(f"{API}/{item['id']}", json={"bogus": 1})).status_code == 422


async def test_delete_and_unknown_ids(auth: httpx.AsyncClient) -> None:
    item = await wish(auth, title="x")
    assert (await auth.delete(f"{API}/{item['id']}")).status_code == 204
    missing = await auth.get(f"{API}/{item['id']}")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "wishlist_item_not_found"
    assert (await auth.delete(f"{API}/{item['id']}")).status_code == 404


async def test_unknown_cover_image_is_rejected(auth: httpx.AsyncClient) -> None:
    response = await auth.post(
        API, json={"title": "x", "cover_image_id": "00000000-0000-0000-0000-000000000000"}
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "image_not_found"


async def upload_cover(http: httpx.AsyncClient) -> str:
    files = {"file": ("c.png", png_bytes(), "image/png")}
    response = await http.post("/api/v1/images", files=files)
    assert response.status_code == 201, response.text
    return str(response.json()["id"])


async def test_acquire_moves_the_item_into_the_collection(auth: httpx.AsyncClient) -> None:
    cover = await upload_cover(auth)
    item = await wish(
        auth,
        title="Dune",
        subtitle="Deluxe",
        authors=["Frank Herbert"],
        barcode=DUNE,
        publisher="Ace",
        published_date="1990",
        language="en",
        page_count=535,
        categories=["Fiction"],
        binding="paperback",
        series_name="Dune",
        series_index=1,
        cover_image_id=cover,
        metadata_source="openlibrary",
        notes="the one with the sandworm cover",
        priority="high",
    )
    purchase = {
        "buy_price": 9.5,
        "buy_currency": "EUR",
        "buy_date": "2026-12-01",
        "bought_at": "Hugendubel",
    }
    response = await auth.post(f"{API}/{item['id']}/acquire", json=purchase)
    assert response.status_code == 201, response.text
    book = response.json()
    expected = {
        "title": "Dune",
        "subtitle": "Deluxe",
        "authors": ["Frank Herbert"],
        "barcode": DUNE,
        "publisher": "Ace",
        "published_date": "1990",
        "language": "en",
        "page_count": 535,
        "categories": ["Fiction"],
        "binding": "paperback",
        "series_name": "Dune",
        "series_index": 1.0,
        "cover_image_id": cover,
        "metadata_source": "openlibrary",
        "buy_price": 9.5,
        "buy_currency": "EUR",
        "buy_date": "2026-12-01",
        "bought_at": "Hugendubel",
        "read_status": "unread",
        "notes": None,  # a shopping note is not a note about the book
    }
    assert {key: book[key] for key in expected} == expected
    assert book["spine_color"]  # derived from the cover like any new book
    assert (await auth.get(f"{API}/{item['id']}")).status_code == 404
    assert (await auth.get(f"/api/v1/books/{book['id']}")).status_code == 200


async def test_acquire_extra_book_fields_win(auth: httpx.AsyncClient) -> None:
    item = await wish(auth, title="Dune", binding="paperback")
    response = await auth.post(
        f"{API}/{item['id']}/acquire",
        json={"extra": {"binding": "hardcover", "condition": "mint", "tags": ["gift"]}},
    )
    assert response.status_code == 201, response.text
    book = response.json()
    assert (book["binding"], book["condition"], book["tags"]) == ("hardcover", "mint", ["gift"])


async def test_acquire_of_a_barcode_owned_meanwhile_keeps_the_item(auth: httpx.AsyncClient) -> None:
    item = await wish(auth, title="Dune", barcode=DUNE)
    owned = await create_book(auth, title="Dune", barcode=DUNE)
    response = await auth.post(f"{API}/{item['id']}/acquire", json={})
    assert response.status_code == 409
    assert response.json()["error"]["code"] == "barcode_exists"
    assert response.json()["error"]["details"]["book_id"] == owned["id"]
    assert (await auth.get(f"{API}/{item['id']}")).status_code == 200


async def test_acquire_rejects_unknown_fields(auth: httpx.AsyncClient) -> None:
    item = await wish(auth, title="x")
    response = await auth.post(f"{API}/{item['id']}/acquire", json={"price": 3})
    assert response.status_code == 422


async def test_wished_books_stay_out_of_the_collection(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    await wish(auth, title="Wanted thing", barcode=DUNE)
    assert (await auth.get("/api/v1/books")).json()["total"] == 0
    assert (await anonymous.get("/api/v1/books", params={"q": "Wanted"})).json()["total"] == 0
    assert (await auth.get(f"/api/v1/books/by-barcode/{DUNE}")).status_code == 404


@pytest.mark.parametrize("field", ["priority", "target_currency"])
async def test_invalid_values_are_422(auth: httpx.AsyncClient, field: str) -> None:
    response = await auth.post(API, json={"title": "x", field: "nope"})
    assert response.status_code == 422
