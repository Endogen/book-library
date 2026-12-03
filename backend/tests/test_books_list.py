"""GET /books: filters, sorting, pagination, search, facets."""

from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.models import BookFile
from booklib.models.enums import FileKind
from tests.helpers import LIBRARY, create_book, create_library, ean13

BOOKS = "/api/v1/books"


@pytest.fixture
async def library(auth: httpx.AsyncClient, anonymous: httpx.AsyncClient) -> dict[str, Any]:
    return await create_library(auth)


async def titles(http: httpx.AsyncClient, **params: Any) -> list[str]:
    response = await http.get(BOOKS, params=params)
    assert response.status_code == 200, response.text
    return [item["title"] for item in response.json()["items"]]


async def test_list_is_public_and_returns_summaries(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    response = await anonymous.get(BOOKS)
    body = response.json()
    assert body["total"] == len(LIBRARY)
    assert body["limit"] == 50
    assert body["offset"] == 0
    item = next(i for i in body["items"] if i["title"] == "Dune")
    assert set(item) == {
        "id",
        "title",
        "subtitle",
        "authors",
        "barcode",
        "cover_image_id",
        "spine_color",
        "spine_image_id",
        "dimensions",
        "page_count",
        "rating",
        "rarity",
        "tags",
        "categories",
        "read_status",
        "has_file",
        "published_date",
        "binding",
        # list columns and the collection views read these without a request per book
        "series_name",
        "series_index",
        "created_at",
        "publisher",
        "language",
        "condition",
        "is_signed",
        "is_first_edition",
        "buy_price",
        "buy_currency",
        "live_price",
        "live_currency",
    }
    assert item["has_file"] is False
    assert "notes" not in item


async def test_default_sort_is_title_case_insensitive(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    result = await titles(anonymous)
    assert result == sorted(result, key=str.lower)


@pytest.mark.parametrize(
    ("sort", "first"),
    [
        ("title", "A Brief History of Time"),
        ("-title", "The Hobbit"),
        ("author", "Dune"),  # Frank Herbert
        ("-author", "Neuromancer"),  # William Gibson
        ("added", "The Hobbit"),
        ("-added", "Good Omens"),
        ("published", "Die Verwandlung"),
        ("-published", "Good Omens"),
        ("-rating", "The Fellowship of the Ring"),
        ("pages", "Die Verwandlung"),
        ("-pages", "Dune"),
        ("price", "Die Verwandlung"),
        ("-price", "The Fellowship of the Ring"),
        ("rarity", "Die Verwandlung"),  # commons first, ties broken by title
        ("-rarity", "Good Omens"),  # legendary
    ],
)
async def test_sorting(
    anonymous: httpx.AsyncClient, library: dict[str, Any], sort: str, first: str
) -> None:
    assert (await titles(anonymous, sort=sort))[0] == first


@pytest.mark.parametrize("sort", ["title\n", "-rating\n", "title ", "tit", "--title"])
async def test_a_malformed_sort_is_a_validation_error_not_a_server_error(
    anonymous: httpx.AsyncClient, library: dict[str, Any], sort: str
) -> None:
    response = await anonymous.get(BOOKS, params={"sort": sort})
    assert response.status_code == 422, response.text


async def test_null_values_sort_last_in_both_directions(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    assert (await titles(anonymous, sort="-rating"))[-1] == "Good Omens"  # no rating
    assert (await titles(anonymous, sort="rating"))[-1] == "Good Omens"
    assert (await titles(anonymous, sort="-price"))[-1] == "Good Omens"  # no price


async def test_invalid_sort_lists_valid_keys(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get(BOOKS, params={"sort": "colour"})
    assert response.status_code == 422
    assert "title" in str(response.json()["error"]["details"])


async def test_unknown_query_parameter_is_rejected(anonymous: httpx.AsyncClient) -> None:
    assert (await anonymous.get(BOOKS, params={"nonsense": "1"})).status_code == 422


async def test_pagination(anonymous: httpx.AsyncClient, library: dict[str, Any]) -> None:
    page1 = (await anonymous.get(BOOKS, params={"limit": 3, "offset": 0})).json()
    page2 = (await anonymous.get(BOOKS, params={"limit": 3, "offset": 3})).json()
    page3 = (await anonymous.get(BOOKS, params={"limit": 3, "offset": 6})).json()
    assert page1["total"] == page2["total"] == page3["total"] == len(LIBRARY)
    assert [len(p["items"]) for p in (page1, page2, page3)] == [3, 3, 1]
    seen = [i["id"] for p in (page1, page2, page3) for i in p["items"]]
    assert len(set(seen)) == len(LIBRARY)
    assert (await anonymous.get(BOOKS, params={"limit": 201})).status_code == 422
    assert (await anonymous.get(BOOKS, params={"limit": 0})).status_code == 422
    assert (await anonymous.get(BOOKS, params={"offset": -1})).status_code == 422


@pytest.mark.parametrize(
    ("params", "expected"),
    [
        ({"author": "J.R.R. Tolkien"}, {"The Hobbit", "The Fellowship of the Ring"}),
        ({"author": "Neil Gaiman"}, {"Good Omens"}),
        ({"author": ["Terry Pratchett", "Neil Gaiman"]}, {"Good Omens"}),
        ({"author": ["Terry Pratchett", "J.R.R. Tolkien"]}, set()),
        ({"tag": "scifi"}, {"Dune", "Neuromancer"}),
        ({"tag": ["scifi", "cyberpunk"]}, {"Neuromancer"}),
        ({"category": "Non-fiction"}, {"A Brief History of Time"}),
        ({"rarity": "rare"}, {"The Fellowship of the Ring", "A Brief History of Time"}),
        (
            {"rarity": ["rare", "legendary"]},
            {"The Fellowship of the Ring", "A Brief History of Time", "Good Omens"},
        ),
        ({"condition": "very_good"}, {"The Fellowship of the Ring"}),
        ({"read_status": "reading"}, {"Dune"}),
        (
            {"read_status": ["unread", "abandoned"]},
            {"Neuromancer", "A Brief History of Time", "Good Omens"},
        ),
        ({"binding": "hardcover"}, {"The Fellowship of the Ring", "A Brief History of Time"}),
        ({"language": "de"}, {"Die Verwandlung"}),
        ({"signed": True}, {"The Fellowship of the Ring"}),
        ({"first_edition": True}, {"Dune"}),
        (
            {"rating_min": 4.5},
            {"The Hobbit", "The Fellowship of the Ring", "A Brief History of Time"},
        ),
        ({"pages_min": 400}, {"The Fellowship of the Ring", "Dune", "Good Omens"}),
        ({"pages_max": 100}, {"Die Verwandlung"}),
        (
            {"pages_min": 300, "pages_max": 450},
            {"The Hobbit", "The Fellowship of the Ring", "Good Omens"},
        ),
        ({"year_min": 1980}, {"Neuromancer", "A Brief History of Time", "Good Omens"}),
        ({"year_max": 1937}, {"The Hobbit", "Die Verwandlung"}),
        ({"year_min": 1950, "year_max": 1970}, {"The Fellowship of the Ring", "Dune"}),
        ({"price_min": 20}, {"The Fellowship of the Ring", "Dune", "A Brief History of Time"}),
        ({"price_max": 8}, {"Neuromancer", "Die Verwandlung"}),
        (
            {"tag": "classic", "read_status": "read", "language": "en"},
            {"The Hobbit", "The Fellowship of the Ring"},
        ),
    ],
)
async def test_filters(
    anonymous: httpx.AsyncClient,
    library: dict[str, Any],
    params: dict[str, Any],
    expected: set[str],
) -> None:
    assert set(await titles(anonymous, **params)) == expected


async def test_has_file_filter(
    anonymous: httpx.AsyncClient, library: dict[str, Any], session: AsyncSession
) -> None:
    session.add(
        BookFile(
            book_id=library["Dune"]["id"],
            kind=FileKind.txt,
            filename="dune.txt",
            mime="text/plain",
            size_bytes=3,
            sha256="x" * 64,
            data=b"abc",
        )
    )
    await session.commit()
    assert await titles(anonymous, has_file=True) == ["Dune"]
    assert "Dune" not in await titles(anonymous, has_file=False)
    dune = next(i for i in (await anonymous.get(BOOKS, params={"q": "dune"})).json()["items"])
    assert dune["has_file"] is True


async def test_total_counts_all_matches_not_just_the_page(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    body = (await anonymous.get(BOOKS, params={"tag": "classic", "limit": 1})).json()
    assert body["total"] == 3
    assert len(body["items"]) == 1


# ------------------------------------------------------------------ search


@pytest.mark.parametrize(
    ("query", "expected_first"),
    [
        ("hobbit", "The Hobbit"),
        ("HOBBIT", "The Hobbit"),
        ("dun", "Dune"),  # prefix
        ("ring fellow", "The Fellowship of the Ring"),  # multi-word, any order
        ("hawking", "A Brief History of Time"),  # author
        ("sandworms", "Dune"),  # summary
        ("cyberpunk", "Neuromancer"),  # tag
        ("Non-fiction", "A Brief History of Time"),  # category
        ("tolkein hobit", "The Hobbit"),  # typos in both words
        ("neuromancr", "Neuromancer"),  # typo
        ("verwandlug", "Die Verwandlung"),  # typo
    ],
)
async def test_search_finds_and_ranks(
    anonymous: httpx.AsyncClient, library: dict[str, Any], query: str, expected_first: str
) -> None:
    result = await titles(anonymous, q=query)
    assert result, f"no result for {query!r}"
    assert result[0] == expected_first


async def test_search_by_author_typo_returns_both_tolkien_books(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    assert set(await titles(anonymous, q="tolkein")) == {"The Hobbit", "The Fellowship of the Ring"}


async def test_search_title_match_outranks_summary_match(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    await create_book(auth, title="Gardening Basics", summary="Mentions a dragon once.")
    await create_book(auth, title="Dragon Rider", summary="Unrelated text.")
    assert (await titles(anonymous, q="dragon"))[0] == "Dragon Rider"


async def test_search_without_matches_is_empty(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    assert await titles(anonymous, q="zzzzqqqq") == []
    assert await titles(anonymous, q="!!!") == []


async def test_search_by_barcode_in_any_spelling(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    barcode = library["The Hobbit"]["barcode"]
    assert await titles(anonymous, q=barcode) == ["The Hobbit"]
    hyphenated = f"{barcode[:3]}-{barcode[3]}-{barcode[4:7]}-{barcode[7:12]}-{barcode[12]}"
    assert await titles(anonymous, q=hyphenated) == ["The Hobbit"]


async def test_search_combines_with_filters_and_explicit_sort(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    assert await titles(anonymous, q="tolkien", rarity="rare") == ["The Fellowship of the Ring"]
    by_pages = await titles(anonymous, q="tolkien", sort="-pages")
    assert by_pages == ["The Fellowship of the Ring", "The Hobbit"]


async def test_search_is_tolerant_of_punctuation_injection(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    assert await titles(anonymous, q="hobbit'; DROP TABLE books;--") == []
    assert await titles(anonymous, q="hobbit & | ! ( ) :*") == ["The Hobbit"]


# ------------------------------------------------------------------ facets


async def test_facets_with_counts(anonymous: httpx.AsyncClient, library: dict[str, Any]) -> None:
    response = await anonymous.get("/api/v1/facets")
    assert response.status_code == 200
    body = response.json()
    tags = {f["value"]: f["count"] for f in body["tags"]}
    assert tags["fantasy"] == 2
    assert tags["classic"] == 3
    assert body["tags"][0]["count"] >= body["tags"][-1]["count"]  # count desc
    authors = {f["value"]: f["count"] for f in body["authors"]}
    assert authors["J.R.R. Tolkien"] == 2
    assert authors["Neil Gaiman"] == 1
    assert {f["value"]: f["count"] for f in body["categories"]} == {"Fiction": 6, "Non-fiction": 1}
    assert {f["value"]: f["count"] for f in body["languages"]} == {"en": 6, "de": 1}
    assert {f["value"] for f in body["publishers"]} >= {"Allen & Unwin", "Ace"}
    assert body["publishers"][0] == {"value": "Allen & Unwin", "count": 2}


async def test_facets_empty_library(anonymous: httpx.AsyncClient) -> None:
    body = (await anonymous.get("/api/v1/facets")).json()
    assert body == {
        "tags": [],
        "categories": [],
        "authors": [],
        "languages": [],
        "publishers": [],
    }


async def test_barcode_unique_across_library_fixture(library: dict[str, Any]) -> None:
    assert library["The Hobbit"]["barcode"] == ean13("978026110221")


@pytest.mark.parametrize(
    "params",
    [
        {"price_max": "1e400"},  # beyond numeric(12,2)
        {"pages_min": str(2**40)},  # beyond int4
        {"offset": str(2**70)},  # beyond int8
        {"author": "a\x00b"},  # NUL cannot be stored or compared in text
    ],
)
async def test_values_postgres_cannot_hold_are_a_422_not_a_500(
    client: httpx.AsyncClient, params: dict[str, str]
) -> None:
    response = await client.get(BOOKS, params=params)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalid_value"
