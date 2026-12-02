"""POST /lookup/candidate/import: lookup candidate -> stored book (cover downloaded safely)."""

import httpx

from tests.helpers import png_bytes
from tests.providers.support import ISBN, FakeWeb
from tests.providers.test_openlibrary import mock_crime_and_punishment

IMPORT = "/api/v1/lookup/candidate/import"
COVER = "https://covers.openlibrary.org/b/id/14935910-L.jpg"


async def looked_up_candidate(http: httpx.AsyncClient) -> dict:
    response = await http.get(f"/api/v1/lookup/barcode/{ISBN}", params={"provider": "openlibrary"})
    return response.json()["results"][0]["candidate"]


async def test_import_requires_login(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.post(IMPORT, json={"candidate": {"title": "x", "provider": "p"}})
    assert response.status_code == 401


async def test_lookup_result_can_be_imported_as_is_with_its_cover(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    cover = web.on(COVER, content=png_bytes((200, 30, 30)), headers={"content-type": "image/png"})
    candidate = await looked_up_candidate(auth)
    response = await auth.post(IMPORT, json={"candidate": candidate})
    assert response.status_code == 201, response.text
    book = response.json()
    assert book["title"] == "Crime and punishment"
    assert book["authors"] == ["Fiódor Dostoievski"]
    assert book["barcode"] == ISBN
    assert book["isbn10"] == "0140449132"
    assert book["publisher"] == "Penguin"
    assert book["published_date"] == "2003"
    assert book["page_count"] == 671
    assert book["language"] == "en"
    assert book["metadata_source"] == "openlibrary"
    assert book["summary"].startswith("From [wikipedia]")
    assert len(book["categories"]) == 8
    assert book["cover_image_id"]
    assert book["spine_color"]  # derived from the downloaded cover
    assert len(cover.calls) == 1
    image = await auth.get(f"/api/v1/images/{book['cover_image_id']}")
    assert image.status_code == 200
    stored = await auth.get(f"/api/v1/books/by-barcode/{ISBN}")
    assert stored.json()["id"] == book["id"]


async def test_extra_fields_override_and_extend_the_candidate(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    candidate = {"title": "Crime", "provider": "manual", "barcode": ISBN, "authors": ["A"]}
    extra = {
        "title": "Crime and Punishment",
        "tags": ["classic"],
        "location": "Shelf 2",
        "notes": "gift",
    }
    response = await auth.post(IMPORT, json={"candidate": candidate, "extra": extra})
    book = response.json()
    assert response.status_code == 201
    assert book["title"] == "Crime and Punishment"
    assert book["tags"] == ["classic"]
    assert book["location"] == "Shelf 2"
    assert book["notes"] == "gift"
    assert book["authors"] == ["A"]
    assert book["cover_image_id"] is None


async def test_importing_twice_is_a_conflict_pointing_at_the_existing_book(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    cover = web.on(COVER, content=png_bytes(), headers={"content-type": "image/png"})
    candidate = await looked_up_candidate(auth)
    first = await auth.post(IMPORT, json={"candidate": candidate})
    second = await auth.post(IMPORT, json={"candidate": candidate})
    assert second.status_code == 409
    error = second.json()["error"]
    assert error["code"] == "barcode_exists"
    assert error["details"]["book_id"] == first.json()["id"]
    assert len(cover.calls) == 1  # no second download
    listing = await auth.get("/api/v1/books")
    assert listing.json()["total"] == 1


async def test_a_failing_cover_download_does_not_lose_the_book(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(COVER, status=404)
    candidate = {"title": "No cover", "provider": "openlibrary", "cover_url": COVER}
    response = await auth.post(IMPORT, json={"candidate": candidate})
    assert response.status_code == 201
    assert response.json()["cover_image_id"] is None


async def test_private_cover_urls_are_never_fetched(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    candidate = {"title": "Sneaky", "provider": "x", "cover_url": "http://127.0.0.1:9/cover.png"}
    response = await auth.post(IMPORT, json={"candidate": candidate})
    assert response.status_code == 201
    assert response.json()["cover_image_id"] is None
    assert web.requests == []
    assert web.unmatched == []


async def test_a_cover_that_is_not_an_image_is_ignored(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(COVER, text="<html>not an image</html>")
    candidate = {"title": "Bad cover", "provider": "x", "cover_url": COVER}
    response = await auth.post(IMPORT, json={"candidate": candidate})
    assert response.status_code == 201
    assert response.json()["cover_image_id"] is None


async def test_invalid_candidate_data_is_a_validation_error(auth: httpx.AsyncClient) -> None:
    candidate = {
        "title": "Odd",
        "provider": "x",
        "published_date": "someday",
        "language": "english",
    }
    response = await auth.post(IMPORT, json={"candidate": candidate})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "validation_error"
    assert response.json()["error"]["details"]["errors"]


async def test_unknown_extra_fields_are_rejected(auth: httpx.AsyncClient) -> None:
    body = {"candidate": {"title": "x", "provider": "p"}, "extra": {"colour": "red"}}
    assert (await auth.post(IMPORT, json=body)).status_code == 422
