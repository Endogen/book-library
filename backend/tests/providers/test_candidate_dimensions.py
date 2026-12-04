"""Providers that know a book's size hand it on as ``dimensions`` (millimetres), end to end:
adapter -> lookup answer -> merge across providers -> imported book."""

import copy

import httpx

from booklib.schemas.book import Dimensions
from booklib.schemas.candidate import BookCandidate
from booklib.services.candidate_merge import merge_candidates
from tests.providers.support import ISBN, FakeWeb, fixture_json
from tests.providers.test_dnb import CODE as DNB_CODE
from tests.providers.test_dnb import SRU
from tests.providers.test_googlebooks import API as GOOGLE
from tests.providers.test_isbndb import API as ISBNDB
from tests.providers.test_isbndb import enable as enable_isbndb
from tests.providers.test_openlibrary import OL, mock_crime_and_punishment

BARCODE = "/api/v1/lookup/barcode/"


async def candidate_of(http: httpx.AsyncClient, provider: str, code: str = ISBN) -> dict:
    response = await http.get(f"{BARCODE}{code}", params={"provider": provider})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]["candidate"]


async def test_google_books_dimensions_strings_become_millimetres(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    volumes = fixture_json("googlebooks_isbn_9780140449136.json")
    volumes["items"][0]["volumeInfo"]["dimensions"] = {
        "height": "19.80 cm",
        "width": "12.90 cm",
        "thickness": "3.00 cm",
    }
    web.on(GOOGLE, json_body=volumes)
    candidate = await candidate_of(client, "googlebooks")
    assert candidate["dimensions"] == {"height_mm": 198.0, "width_mm": 129.0, "thickness_mm": 30.0}


async def test_open_library_reads_the_editions_physical_dimensions(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    edition = fixture_json("openlibrary_edition_OL23140636M.json")
    edition["physical_dimensions"] = "7.8 x 5.1 x 1.2 inches"
    web.on(f"{OL}/books/OL23140636M.json", json_body=edition)
    candidate = await candidate_of(client, "openlibrary")
    assert candidate["dimensions"] == {"height_mm": 198.1, "width_mm": 129.5, "thickness_mm": 30.5}


async def test_isbndb_labelled_dimensions_map_length_to_width_and_width_to_spine(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{ISBNDB}/book/{ISBN}", file="isbndb_book_9780140449136.json")
    await enable_isbndb(auth)
    candidate = await candidate_of(auth, "isbndb")
    assert candidate["dimensions"] == {"height_mm": 198.1, "width_mm": 129.5, "thickness_mm": 30.5}


async def test_isbndb_structured_dimensions_win_over_the_text(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    book = copy.deepcopy(fixture_json("isbndb_book_9780140449136.json"))
    book["book"]["dimensions_structured"] = {
        "height": {"unit": "centimeters", "value": 20},
        "length": {"unit": "centimeters", "value": 13},
        "width": {"unit": "centimeters", "value": 3.1},
    }
    web.on(f"{ISBNDB}/book/{ISBN}", json_body=book)
    await enable_isbndb(auth)
    candidate = await candidate_of(auth, "isbndb")
    assert candidate["dimensions"] == {"height_mm": 200.0, "width_mm": 130.0, "thickness_mm": 31.0}


async def test_dnb_catalogue_height_is_the_only_axis_it_knows(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(SRU, file="dnb_9783446234130.xml")  # 300 $c "22 cm"
    candidate = await candidate_of(client, "dnb", DNB_CODE)
    assert candidate["dimensions"] == {"height_mm": 220.0, "width_mm": None, "thickness_mm": None}


async def test_a_provider_without_sizes_says_nothing(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    assert (await candidate_of(client, "openlibrary"))["dimensions"] is None


def candidate(provider: str, dimensions: Dimensions | None) -> BookCandidate:
    return BookCandidate(title="T", provider=provider, dimensions=dimensions)


def test_merge_takes_the_sizes_from_the_first_provider_that_has_any() -> None:
    sized = Dimensions(height_mm=200, width_mm=130, thickness_mm=30)
    merged = merge_candidates([candidate("a", None), candidate("b", sized)], "a")
    assert merged is not None
    assert merged.dimensions == sized
    assert merged.field_sources["dimensions"] == "b"


def test_merge_keeps_one_providers_three_axes_together() -> None:
    height_only = Dimensions(height_mm=220)
    full = Dimensions(height_mm=198, width_mm=129, thickness_mm=30)
    merged = merge_candidates([candidate("dnb", height_only), candidate("isbndb", full)], "dnb")
    assert merged is not None
    assert merged.dimensions == height_only  # never a mix of two editions' measurements


async def test_an_imported_candidate_carries_its_dimensions_into_the_book(
    auth: httpx.AsyncClient,
) -> None:
    sized = {"height_mm": 198.0, "width_mm": 129.0, "thickness_mm": None}
    response = await auth.post(
        "/api/v1/lookup/candidate/import",
        json={"candidate": {"title": "Sized", "provider": "manual", "dimensions": sized}},
    )
    assert response.status_code == 201, response.text
    assert response.json()["dimensions"] == sized
