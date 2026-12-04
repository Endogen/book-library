"""Tagging, categories, facets and duplicate detection through the tools."""

import uuid

import httpx
from fastapi import FastAPI

from booklib.services.book_bulk import drop_tags, merge_tags
from tests.helpers import create_book, ean13
from tests.mcp.support import call, connect, payload


def test_merge_tags_keeps_order_and_ignores_case_duplicates() -> None:
    assert merge_tags(["Fantasy", "classic"], ["fantasy", "new", "NEW", "x"]) == [
        "Fantasy",
        "classic",
        "new",
        "x",
    ]


def test_drop_tags_is_case_insensitive_and_tolerates_absent_tags() -> None:
    assert drop_tags(["Fantasy", "classic"], ["FANTASY", "missing"]) == ["classic"]


async def test_add_tags_to_many_books_keeps_existing_tags(
    app: FastAPI, token: str, library: dict
) -> None:
    ids = [library["Dune"]["id"], library["Neuromancer"]["id"]]
    async with connect(app, token) as client:
        result = payload(await call(client, "add_tags", book_ids=ids, tags=["to-lend", "SCIFI"]))
    by_title = {r["title"]: r for r in result["results"]}
    assert result["changed"] == 2
    assert by_title["Dune"]["tags"] == ["scifi", "to-lend"]
    assert by_title["Neuromancer"]["tags"] == ["scifi", "cyberpunk", "to-lend"]


async def test_bulk_edit_reports_unknown_ids_without_stopping_the_others(
    app: FastAPI, token: str, library: dict
) -> None:
    good, bad = library["Dune"]["id"], str(uuid.uuid4())
    async with connect(app, token) as client:
        result = payload(
            await call(client, "add_tags", book_ids=[bad, good, "nonsense"], tags=["x"])
        )
        found = payload(await call(client, "search_books", tag="x"))
    ok = {r["id"]: r["ok"] for r in result["results"]}
    assert ok == {bad: False, good: True, "nonsense": False}
    assert result["changed"] == 1
    assert "2 failed" in result["summary"]
    assert found["total"] == 1


async def test_remove_tags(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        result = payload(
            await call(
                client, "remove_tags", book_ids=[library["Dune"]["id"]], tags=["SCIFI", "nothing"]
            )
        )
    assert result["results"][0]["tags"] == []


async def test_set_categories_replaces_the_whole_list(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        ids = [library["Dune"]["id"]]
        replaced = payload(
            await call(client, "set_categories", book_ids=ids, categories=["Sci-Fi", "Classic"])
        )
        cleared = payload(await call(client, "set_categories", book_ids=ids, categories=[]))
    assert replaced["results"][0]["categories"] == ["Sci-Fi", "Classic"]
    assert cleared["results"][0]["categories"] == []


async def test_facets_list_values_with_counts_most_used_first(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        facets = payload(await call(client, "list_facets", kinds=["tags", "languages"]))
    assert next(iter(facets["tags"])) == "classic"
    assert facets["tags"]["classic"] == 3
    assert facets["languages"]["en"] == 6
    assert "authors" not in facets


async def test_find_duplicates_reports_all_three_kinds(
    app: FastAPI, token: str, auth: httpx.AsyncClient
) -> None:
    shared = {"isbn10": "0140449132"}  # two barcodes claiming one ISBN-10: usually a typo
    first = ean13("978014044913")
    await create_book(auth, title="The Hobbit", authors=["J.R.R. Tolkien"], barcode=first, **shared)
    await create_book(
        auth, title="Hobbit", authors=["J.R.R. Tolkien"], barcode=ean13("590123412345"), **shared
    )
    await create_book(auth, title="Other", authors=["J. R. R. Tolkien"])
    async with connect(app, token) as client:
        found = payload(await call(client, "find_duplicates"))
    assert len(found["same_title_and_author"]) == 1
    assert {b["title"] for b in found["same_title_and_author"][0]} == {"The Hobbit", "Hobbit"}
    assert len(found["near_identical_barcodes"]) == 1
    assert found["author_spellings"]
    assert "same title and author" in found["summary"]


async def test_find_duplicates_on_a_clean_library_says_so(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        found = payload(await call(client, "find_duplicates"))
    assert found["summary"].startswith("No duplicates")
