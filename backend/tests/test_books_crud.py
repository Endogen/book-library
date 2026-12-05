"""Books CRUD, identifier normalisation and validation through the HTTP API."""

import uuid

import httpx
import pytest

from tests.helpers import create_book, ean13

BOOKS = "/api/v1/books"


async def test_writes_require_login(client: httpx.AsyncClient) -> None:
    some_id = uuid.uuid4()
    assert (await client.post(BOOKS, json={"title": "x"})).status_code == 401
    assert (await client.patch(f"{BOOKS}/{some_id}", json={"title": "x"})).status_code == 401
    assert (await client.delete(f"{BOOKS}/{some_id}")).status_code == 401


async def test_create_with_title_only_applies_defaults(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="  Dune  ")
    assert book["title"] == "Dune"
    assert book["authors"] == []
    assert book["tags"] == []
    assert book["read_status"] == "unread"
    assert book["is_signed"] is False
    assert book["files"] == []
    assert book["price_history"] == []
    assert uuid.UUID(book["id"])
    assert book["created_at"]


async def test_create_normalises_lists_and_text(auth: httpx.AsyncClient) -> None:
    book = await create_book(
        auth,
        title="Dune",
        authors=[" Frank Herbert ", "", "Frank Herbert"],
        tags=["scifi", " scifi ", "classic"],
        language="EN",
        buy_currency="eur",
        subtitle="   ",
        spine_color="#AABBCC",
    )
    assert book["authors"] == ["Frank Herbert"]
    assert book["tags"] == ["scifi", "classic"]
    assert book["language"] == "en"
    assert book["buy_currency"] == "EUR"
    assert book["subtitle"] is None
    assert book["spine_color"] == "#aabbcc"


async def test_money_and_ratings_are_json_numbers(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, buy_price=12.5, rating=4.5, series_index=2)
    assert book["buy_price"] == 12.5
    assert book["rating"] == 4.5
    assert book["series_index"] == 2


@pytest.mark.parametrize(
    ("raw", "barcode", "isbn10"),
    [
        ("978-0-306-40615-7", "9780306406157", "0306406152"),
        ("0-306-40615-2", "9780306406157", "0306406152"),
        ("0 8044 2957 X", "9780804429573", "080442957X"),
        ("0-8044-2957-x", "9780804429573", "080442957X"),
        ("ISBN: 978-0-306-40615-7", "9780306406157", "0306406152"),
        ("isbn-10 0 306 40615 2", "9780306406157", "0306406152"),
        ("4006381333931", "4006381333931", None),
        ("036000291452", "0036000291452", None),
    ],
)
async def test_barcode_is_normalised_and_isbn10_derived(
    auth: httpx.AsyncClient, raw: str, barcode: str, isbn10: str | None
) -> None:
    book = await create_book(auth, barcode=raw)
    assert book["barcode"] == barcode
    assert book["isbn10"] == isbn10


async def test_isbn10_with_label_derives_barcode_and_lookup_by_label(
    auth: httpx.AsyncClient,
) -> None:
    book = await create_book(auth, isbn10="ISBN 0-306-40615-2")
    assert book["isbn10"] == "0306406152"
    found = await auth.get(BOOKS, params={"q": "ISBN: 978-0-306-40615-7"})
    assert [item["id"] for item in found.json()["items"]] == [book["id"]]


async def test_isbn10_alone_derives_barcode(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, isbn10="0-306-40615-2")
    assert book["barcode"] == "9780306406157"
    assert book["isbn10"] == "0306406152"


ARABIC_INDIC_ISBN13 = "".join(chr(0x0660 + int(d)) for d in "9780306406157")


@pytest.mark.parametrize(
    "bad", ["9780306406158", "12345", "abcdefghijklm", "0306406153", ARABIC_INDIC_ISBN13]
)
async def test_invalid_barcodes_are_rejected(auth: httpx.AsyncClient, bad: str) -> None:
    response = await auth.post(BOOKS, json={"title": "x", "barcode": bad})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"


async def test_duplicate_barcode_conflicts_and_names_existing_book(
    auth: httpx.AsyncClient,
) -> None:
    first = await create_book(auth, title="First", barcode="9780306406157")
    response = await auth.post(BOOKS, json={"title": "Second", "barcode": "0-306-40615-2"})
    assert response.status_code == 409
    error = response.json()["error"]
    assert error["code"] == "barcode_exists"
    assert error["details"]["book_id"] == first["id"]


@pytest.mark.parametrize(
    "payload",
    [
        {"title": ""},
        {"title": "x", "rating": 5.5},
        {"title": "x", "rating": -1},
        {"title": "x", "language": "english"},
        {"title": "x", "published_date": "19xx"},
        {"title": "x", "page_count": -3},
        {"title": "x", "buy_price": -1},
        {"title": "x", "buy_currency": "EURO"},
        {"title": "x", "binding": "scroll"},
        {"title": "x", "spine_color": "red"},
        {"title": "x", "dimensions": {"height_mm": -5}},
        {"title": "x", "dimensions": {"depth": 5}},
        {"title": "x", "dimensions": {"height_mm": 1000.5}},  # a typo, not a book
        {"title": "x", "dimensions": {"thickness_mm": 0}},
        {"title": "x", "dimensions": {"width_mm": "wide"}},
        {"title": "x", "not_a_field": 1},
        {},
    ],
)
async def test_invalid_payloads_return_422_with_details(
    auth: httpx.AsyncClient, payload: dict
) -> None:
    response = await auth.post(BOOKS, json=payload)
    assert response.status_code == 422
    body = response.json()["error"]
    assert body["code"] == "validation_error"
    assert body["details"]["errors"]


async def test_dimensions_round_trip(auth: httpx.AsyncClient) -> None:
    dims = {"height_mm": 210.0, "width_mm": 135.0, "thickness_mm": 28.5}
    book = await create_book(auth, dimensions=dims)
    assert book["dimensions"] == dims
    fetched = (await auth.get(f"{BOOKS}/{book['id']}")).json()
    assert fetched["dimensions"] == dims


async def test_each_dimension_is_independent_and_patch_replaces_the_set(
    auth: httpx.AsyncClient,
) -> None:
    book = await create_book(auth, dimensions={"width_mm": 130})
    assert book["dimensions"] == {"height_mm": None, "width_mm": 130.0, "thickness_mm": None}
    patched = await auth.patch(f"{BOOKS}/{book['id']}", json={"dimensions": {"height_mm": 1000}})
    assert patched.status_code == 200
    assert patched.json()["dimensions"] == {
        "height_mm": 1000.0,
        "width_mm": None,
        "thickness_mm": None,
    }
    cleared = await auth.patch(f"{BOOKS}/{book['id']}", json={"dimensions": None})
    assert cleared.json()["dimensions"] is None


async def test_unknown_cover_image_is_rejected(auth: httpx.AsyncClient) -> None:
    response = await auth.post(BOOKS, json={"title": "x", "cover_image_id": str(uuid.uuid4())})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "image_not_found"


async def test_get_book_returns_full_record(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    created = await create_book(auth, title="Dune", notes="private notes", lent_to="Anna")
    response = await auth.get(f"{BOOKS}/{created['id']}")
    assert response.status_code == 200
    assert response.json() == created
    visitor = (await anonymous.get(f"{BOOKS}/{created['id']}")).json()  # public read, redacted
    assert visitor == {**created, "notes": None, "lent_to": None, "loans": []}


async def test_get_unknown_book_is_404(client: httpx.AsyncClient) -> None:
    response = await client.get(f"{BOOKS}/{uuid.uuid4()}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "book_not_found"
    assert (await client.get(f"{BOOKS}/not-a-uuid")).status_code == 422


async def test_patch_changes_only_given_fields_and_can_clear(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Dune", subtitle="Book one", rating=4, tags=["a"])
    response = await auth.patch(
        f"{BOOKS}/{book['id']}", json={"subtitle": None, "rating": 5, "tags": ["b", "c"]}
    )
    assert response.status_code == 200
    updated = response.json()
    assert updated["title"] == "Dune"
    assert updated["subtitle"] is None
    assert updated["rating"] == 5
    assert updated["tags"] == ["b", "c"]
    assert updated["updated_at"] >= book["updated_at"]
    assert updated["created_at"] == book["created_at"]


async def test_patch_rejects_null_title_and_unknown_book(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Dune")
    assert (await auth.patch(f"{BOOKS}/{book['id']}", json={"title": None})).status_code == 422
    missing = await auth.patch(f"{BOOKS}/{uuid.uuid4()}", json={"title": "x"})
    assert missing.status_code == 404


async def test_patch_barcode_updates_isbn10_and_detects_conflicts(auth: httpx.AsyncClient) -> None:
    await create_book(auth, title="Taken", barcode=ean13("978030640615"))
    other = await create_book(auth, title="Other")
    changed = await auth.patch(f"{BOOKS}/{other['id']}", json={"barcode": "978-0-8044-2957-3"})
    assert changed.json()["isbn10"] == "080442957X"
    clash = await auth.patch(f"{BOOKS}/{other['id']}", json={"barcode": "9780306406157"})
    assert clash.status_code == 409
    cleared = await auth.patch(f"{BOOKS}/{other['id']}", json={"barcode": None})
    assert cleared.json()["barcode"] is None


async def test_delete_book(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Gone")
    assert (await auth.delete(f"{BOOKS}/{book['id']}")).status_code == 204
    assert (await auth.get(f"{BOOKS}/{book['id']}")).status_code == 404
    assert (await auth.delete(f"{BOOKS}/{book['id']}")).status_code == 404


async def test_by_barcode_finds_book_with_any_isbn_spelling(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    book = await create_book(auth, title="Classic", barcode="9780306406157")
    for spelling in ("9780306406157", "978-0-306-40615-7", "0-306-40615-2", "0306406152"):
        response = await anonymous.get(f"{BOOKS}/by-barcode/{spelling}")
        assert response.status_code == 200, spelling
        assert response.json()["id"] == book["id"]


async def test_by_barcode_unknown_and_invalid(client: httpx.AsyncClient) -> None:
    missing = await client.get(f"{BOOKS}/by-barcode/4006381333931")
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "book_not_found"
    invalid = await client.get(f"{BOOKS}/by-barcode/123")
    assert invalid.status_code == 422
    assert invalid.json()["error"]["code"] == "invalid_barcode"


async def test_nul_byte_in_a_text_field_is_a_422_not_a_500(auth: httpx.AsyncClient) -> None:
    response = await auth.post(BOOKS, json={"title": "Bad\x00title"})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_value"
