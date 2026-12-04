"""Open Library provider (verified live 2026-12-02; fixtures are real captured responses)."""

from typing import Any

import httpx

from tests.providers.support import ISBN, FakeWeb

BARCODE = "/api/v1/lookup/barcode/"
OL = "https://openlibrary.org"


def mock_crime_and_punishment(web: FakeWeb) -> None:
    web.on(f"{OL}/api/books", file="openlibrary_data_9780140449136.json")
    web.on(f"{OL}/books/OL23140636M.json", file="openlibrary_edition_OL23140636M.json")
    web.on(f"{OL}/works/OL166894W.json", file="openlibrary_work_OL166894W.json")


async def candidate_of(
    http: httpx.AsyncClient, code: str = ISBN, provider: str = "openlibrary"
) -> dict[str, Any]:
    response = await http.get(f"{BARCODE}{code}", params={"provider": provider})
    assert response.status_code == 200, response.text
    return response.json()["results"][0]


async def test_barcode_lookup_normalises_open_library_data(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    result = await candidate_of(client)
    assert result["ok"] is True
    candidate = result["candidate"]
    assert candidate["provider"] == "openlibrary"
    assert candidate["title"] == "Crime and punishment"
    assert candidate["authors"] == ["Fiódor Dostoievski"]
    assert candidate["barcode"] == ISBN
    assert candidate["isbn10"] == "0140449132"
    assert candidate["publisher"] == "Penguin"
    assert candidate["published_date"] == "2003"
    assert candidate["page_count"] == 671
    assert candidate["language"] == "en"  # /languages/eng -> ISO 639-1
    assert candidate["cover_url"] == "https://covers.openlibrary.org/b/id/14935910-L.jpg"
    assert (
        candidate["provider_url"]
        == "https://openlibrary.org/books/OL23140636M/Crime_and_punishment"
    )
    assert candidate["confidence"] == 1.0


async def test_description_comes_from_the_work_without_the_markdown_footer(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    summary = (await candidate_of(client))["candidate"]["summary"]
    assert summary.startswith("From [wikipedia]")
    assert "Raskolnikov" in summary
    assert "See also" not in summary


async def test_categories_are_title_cased_deduplicated_capped_and_drop_junk(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    mock_crime_and_punishment(web)
    categories = (await candidate_of(client))["candidate"]["categories"]
    assert len(categories) == 8
    assert len({c.casefold() for c in categories}) == 8
    assert categories[0] == "English Translations"
    assert all("_" not in c for c in categories)  # 'open_syllabus_project' style tags dropped
    assert "Russian Literature" in categories


async def test_enrichment_failures_do_not_lose_the_basic_record(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/api/books", file="openlibrary_data_9780140449136.json")
    web.on(f"{OL}/books/OL23140636M.json", status=500)
    result = await candidate_of(client)
    assert result["ok"] is True
    assert result["candidate"]["title"] == "Crime and punishment"
    assert result["candidate"]["summary"] is None
    assert result["candidate"]["language"] is None


async def test_unknown_isbn_is_ok_but_has_no_candidate(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/api/books", json_body={})
    result = await candidate_of(client)
    assert result == {"provider": "openlibrary", "ok": True, "error": None, "candidate": None}


async def test_subtitle_and_missing_cover_and_sparse_record(
    client: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(f"{OL}/api/books", file="openlibrary_data_9783446234130.json")
    candidate = (await candidate_of(client, "9783446234130"))["candidate"]
    assert candidate["subtitle"] == "Philosophie der Medizin"
    assert candidate["cover_url"] is None
    assert candidate["categories"] == ["Medicine", "Philosophy", "Health"]
    assert candidate["publisher"] == "Hanser"


async def test_text_search_maps_search_json_docs(client: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(f"{OL}/search.json", file="openlibrary_search_crime.json")
    response = await client.get(
        "/api/v1/lookup/text",
        params={"title": "Crime and Punishment", "author": "Dostoevsky", "provider": "openlibrary"},
    )
    assert response.status_code == 200
    group = response.json()["results"][0]
    assert group["provider"] == "openlibrary"
    first = group["candidates"][0]
    assert first["title"] == "Crime and Punishment"
    assert first["cover_url"].startswith("https://covers.openlibrary.org/b/id/")
    assert first["provider_url"].startswith("https://openlibrary.org/works/")
    assert first["barcode"] is None  # a work spans many editions: no barcode is guessed
    # first_publish_year is the WORK's year, not this edition's: it must not become a date
    assert first["published_date"] is None
    assert all(c["published_date"] is None for c in group["candidates"])
    request = web.requests[0]
    assert request.url.params["title"] == "Crime and Punishment"
    assert request.url.params["author"] == "Dostoevsky"
