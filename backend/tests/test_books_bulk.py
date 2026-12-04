"""Bulk routes: every matching id (`GET /books/ids`), tag edits and deletion in one transaction."""

import uuid
from typing import Any

import httpx
import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ValidationFailed
from booklib.models import Book, BookFile, PriceHistory
from booklib.models.enums import FileKind
from booklib.services import book_bulk
from booklib.services.book_bulk import clean_tags, edit_tag_list
from tests.helpers import LIBRARY, create_book, create_library

BOOKS = "/api/v1/books"
IDS = f"{BOOKS}/ids"
TAGS = f"{BOOKS}/bulk/tags"
DELETE = f"{BOOKS}/bulk/delete"


@pytest.fixture
async def library(auth: httpx.AsyncClient) -> dict[str, Any]:
    return await create_library(auth)


def ids_of(library: dict[str, Any], *titles: str) -> list[str]:
    return [library[title]["id"] for title in titles]


async def attach_file(session: AsyncSession, book_id: str) -> None:
    session.add(
        BookFile(
            book_id=uuid.UUID(book_id),
            kind=FileKind.txt,
            filename="copy.txt",
            mime="text/plain",
            size_bytes=3,
            sha256="y" * 64,
            data=b"abc",
        )
    )
    await session.commit()


async def every_page(http: httpx.AsyncClient, params: dict[str, Any]) -> list[str]:
    ids: list[str] = []
    while True:
        response = await http.get(BOOKS, params={**params, "limit": 2, "offset": len(ids)})
        assert response.status_code == 200, response.text
        items = response.json()["items"]
        ids += [item["id"] for item in items]
        if not items:
            return ids


async def tags_of(http: httpx.AsyncClient, book_id: str) -> list[str]:
    return (await http.get(f"{BOOKS}/{book_id}")).json()["tags"]


# ------------------------------------------------------------- tag rule


def test_tag_rule_ignores_case_keeps_the_books_spelling_and_strips_blanks() -> None:
    assert clean_tags([" Signed ", "", "signed", "Gift"]) == ["Signed", "Gift"]
    assert edit_tag_list(["SciFi", "classic"], add=["scifi", "to-lend "], remove=[]) == [
        "SciFi",
        "classic",
        "to-lend",
    ]
    assert edit_tag_list(["SciFi", "classic"], add=[], remove=["CLASSIC", "absent"]) == ["SciFi"]


def test_removals_apply_before_additions() -> None:
    assert edit_tag_list(["Old"], add=["old"], remove=["OLD"]) == ["old"]


# ------------------------------------------------------------- GET /books/ids


@pytest.mark.parametrize(
    "params",
    [
        {},
        {"tag": "classic"},
        {"tag": ["fantasy", "classic"], "read_status": ["read", "unread"]},
        {"q": "tolkein"},
        {"q": "dune"},
        {"q": "hobbit", "sort": "-pages"},
        {"sort": "-added"},
        {"year_min": 1950, "pages_max": 500},
        {"price_min": 20},
        {"has_file": True},
        {"has_file": False, "sort": "price"},
    ],
)
async def test_ids_match_every_page_of_the_list_in_the_same_order(
    auth: httpx.AsyncClient, library: dict[str, Any], session: AsyncSession, params: dict
) -> None:
    await attach_file(session, library["Dune"]["id"])
    response = await auth.get(IDS, params=params)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["ids"] == await every_page(auth, params)
    assert body["total"] == len(body["ids"])


async def test_a_visitor_gets_the_same_ids_and_the_same_refusals_as_on_the_list(
    anonymous: httpx.AsyncClient, library: dict[str, Any]
) -> None:
    body = (await anonymous.get(IDS, params={"tag": "classic"})).json()
    assert body["total"] == 3
    assert body["ids"] == await every_page(anonymous, {"tag": "classic"})
    for private in ({"has_file": True}, {"price_max": 10}, {"sort": "-price"}):
        listed, ids = (
            await anonymous.get(BOOKS, params=private),
            await anonymous.get(IDS, params=private),
        )
        assert listed.status_code == ids.status_code == 403
        assert ids.json()["error"] == listed.json()["error"]


async def test_ids_reject_what_the_list_rejects(anonymous: httpx.AsyncClient) -> None:
    assert (await anonymous.get(IDS, params={"colour": "red"})).status_code == 422
    assert (await anonymous.get(IDS, params={"sort": "nonsense"})).status_code == 422
    assert (await anonymous.get(IDS, params={"limit": 5})).status_code == 422  # no paging here


# ------------------------------------------------------------- POST /books/bulk/tags


async def test_tagging_is_owner_only(anonymous: httpx.AsyncClient, library: dict) -> None:
    response = await anonymous.post(TAGS, json={"ids": ids_of(library, "Dune"), "add": ["x"]})
    assert response.status_code == 401
    assert (await anonymous.get(IDS, params={"tag": "x"})).json()["total"] == 0


async def test_adding_tags_ignores_case_and_reports_counts(
    auth: httpx.AsyncClient, library: dict
) -> None:
    ids = ids_of(library, "Dune", "Neuromancer", "The Hobbit")
    response = await auth.post(TAGS, json={"ids": ids, "add": ["SCIFI", " to-lend "]})
    assert response.status_code == 200, response.text
    assert response.json() == {"changed": 3, "unchanged": 0, "missing": []}
    assert await tags_of(auth, library["Dune"]["id"]) == ["scifi", "to-lend"]
    assert await tags_of(auth, library["The Hobbit"]["id"]) == [
        "fantasy",
        "classic",
        "SCIFI",
        "to-lend",
    ]
    again = await auth.post(TAGS, json={"ids": ids, "add": ["to-LEND"]})
    assert again.json() == {"changed": 0, "unchanged": 3, "missing": []}


async def test_removing_tags_ignores_case_and_lists_unknown_ids(
    auth: httpx.AsyncClient, library: dict
) -> None:
    unknown = str(uuid.uuid4())
    ids = [*ids_of(library, "The Hobbit", "Dune"), unknown, library["Dune"]["id"]]
    response = await auth.post(TAGS, json={"ids": ids, "remove": ["CLASSIC", "Fantasy"]})
    assert response.json() == {"changed": 1, "unchanged": 1, "missing": [unknown]}
    assert await tags_of(auth, library["The Hobbit"]["id"]) == []


async def test_a_tag_edit_needs_a_tag_and_valid_ids(auth: httpx.AsyncClient, library: dict) -> None:
    ids = ids_of(library, "Dune")
    assert (await auth.post(TAGS, json={"ids": ids})).status_code == 422
    assert (await auth.post(TAGS, json={"ids": ids, "add": ["  "]})).status_code == 422
    assert (await auth.post(TAGS, json={"ids": [], "add": ["x"]})).status_code == 422
    assert (await auth.post(TAGS, json={"ids": ["nope"], "add": ["x"]})).status_code == 422


async def test_a_failing_book_rolls_back_the_whole_edit(
    auth: httpx.AsyncClient, session: AsyncSession
) -> None:
    roomy = await create_book(auth, title="Roomy", tags=["a"])
    full = await create_book(auth, title="Full", tags=[f"t{i}" for i in range(200)])
    response = await auth.post(TAGS, json={"ids": [roomy["id"], full["id"]], "add": ["new"]})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "too_many_tags"
    assert await tags_of(auth, roomy["id"]) == ["a"]


async def test_a_book_the_edit_does_not_change_keeps_its_updated_at(
    library: dict, session: AsyncSession
) -> None:
    dune = uuid.UUID(library["Dune"]["id"])
    before = await session.scalar(select(Book.updated_at).where(Book.id == dune))
    result = await book_bulk.edit_tags(session, [dune], add=["SciFi"])
    assert result.changed == 0
    session.expire_all()
    assert await session.scalar(select(Book.updated_at).where(Book.id == dune)) == before


async def test_the_service_refuses_more_ids_than_the_limit(session: AsyncSession) -> None:
    too_many = [uuid.uuid4() for _ in range(book_bulk.MAX_BULK_IDS + 1)]
    with pytest.raises(ValidationFailed):
        await book_bulk.edit_tags(session, too_many, add=["x"])


# ------------------------------------------------------------- POST /books/bulk/delete


async def test_deleting_is_owner_only(anonymous: httpx.AsyncClient, library: dict) -> None:
    response = await anonymous.post(DELETE, json={"ids": ids_of(library, "Dune")})
    assert response.status_code == 401
    assert (await anonymous.get(BOOKS)).json()["total"] == len(LIBRARY)


async def test_bulk_delete_removes_books_with_their_files_and_prices(
    auth: httpx.AsyncClient, library: dict, session: AsyncSession
) -> None:
    dune, hobbit = ids_of(library, "Dune", "The Hobbit")
    await attach_file(session, dune)
    session.add(PriceHistory(book_id=uuid.UUID(dune), price=10, currency="EUR", source="x"))
    await session.commit()
    unknown = str(uuid.uuid4())
    response = await auth.post(DELETE, json={"ids": [dune, hobbit, unknown, dune]})
    assert response.status_code == 200, response.text
    assert response.json() == {"deleted": 2, "missing": [unknown]}
    assert (await auth.get(f"{BOOKS}/{dune}")).status_code == 404
    assert (await auth.get(BOOKS)).json()["total"] == len(LIBRARY) - 2
    assert await session.scalar(select(func.count()).select_from(BookFile)) == 0
    assert await session.scalar(select(func.count()).select_from(PriceHistory)) == 0
    repeated = await auth.post(DELETE, json={"ids": [dune]})
    assert repeated.json() == {"deleted": 0, "missing": [dune]}
