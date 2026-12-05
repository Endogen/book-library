"""Reading log, loans and quotes over MCP (docs/design/book-records.md)."""

from datetime import date, timedelta
from typing import Any

import httpx
import pytest
from fastapi import FastAPI

from tests.helpers import create_book
from tests.mcp.conftest import AppFactory
from tests.mcp.support import call, connect, expect_error, payload, text_of

TODAY = date.today()


async def test_reading_status_then_a_re_read_keeps_both_reads(
    app: FastAPI, token: str, auth: httpx.AsyncClient
) -> None:
    created = await create_book(auth, title="Dune")
    async with connect(app, token) as client:
        await call(
            client,
            "set_reading_status",
            book_id=created["id"],
            status="read",
            read_date="2015-04-01",
        )
        await call(client, "set_reading_status", book_id=created["id"], status="unread")
        started = payload(
            await call(client, "set_reading_status", book_id=created["id"], status="reading")
        )
        assert started["started_date"] == TODAY.isoformat()  # not the 2015 read's start
        await call(client, "set_reading_status", book_id=created["id"], status="read")
        book = payload(await call(client, "get_book", book_id=created["id"]))["book"]
    assert [(r["outcome"], r["finished_on"]) for r in book["readings"]] == [
        ("read", "2015-04-01"),
        ("read", TODAY.isoformat()),
    ]
    assert "book_id" not in book["readings"][0]


async def test_a_past_read_and_review(app: FastAPI, token: str, auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    async with connect(app, token) as client:
        logged = payload(
            await call(client, "add_reading", book_id=created["id"], finished_on="2001-02-01")
        )
        await call(client, "update_book", book_id=created["id"], review="Still the best.")
        book = payload(await call(client, "get_book", book_id=created["id"]))["book"]
    assert logged["read_status"] == "read"
    assert book["review"] == "Still the best."


async def test_lend_list_and_return(app: FastAPI, token: str, auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    yesterday = (TODAY - timedelta(days=1)).isoformat()
    async with connect(app, token) as client:
        lent = payload(
            await call(
                client,
                "lend_book",
                book_id=created["id"],
                borrower="Anna",
                lent_on="2026-01-01",
                due_on=yesterday,
            )
        )
        assert lent["loan"]["borrower"] == "Anna"
        again = await call(client, "lend_book", book_id=created["id"], borrower="Ben")
        assert again.is_error and "Anna" in text_of(again)
        listed = payload(await call(client, "list_loans"))
        assert listed["total"] == 1
        assert listed["loans"][0]["book"]["title"] == "Dune"
        back = payload(await call(client, "return_book", book_id=created["id"]))
        assert back["loan"]["returned_on"] == TODAY.isoformat()
        nothing_out = await call(client, "return_book", book_id=created["id"])
    assert nothing_out.is_error and "not lent" in text_of(nothing_out)


async def test_quotes(app: FastAPI, token: str, auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    async with connect(app, token) as client:
        await call(
            client,
            "add_quote",
            book_id=created["id"],
            text="Fear is the mind-killer.",
            page="8",
            note="mine",
        )
        found = payload(await call(client, "search_quotes", q="mind killer"))
    assert found["total"] == 1
    assert found["quotes"][0]["note"] == "mine"


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("list_loans", {}),
        ("lend_book", {"book_id": "00000000-0000-0000-0000-000000000000", "borrower": "x"}),
        ("add_quote", {"book_id": "00000000-0000-0000-0000-000000000000", "text": "x"}),
    ],
)
async def test_open_mode_visitors_need_a_token_for_loans_and_writes(
    make_app: AppFactory, name: str, arguments: dict[str, Any]
) -> None:
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        error = await expect_error(call(client, name, **arguments))
    assert error.error.code == -32001


async def test_open_mode_visitors_search_quotes_without_notes(
    make_app: AppFactory, auth: httpx.AsyncClient
) -> None:
    created = await create_book(auth, title="Dune")
    await auth.post(
        f"/api/v1/books/{created['id']}/quotes",
        json={"text": "Fear is the mind-killer.", "note": "mine"},
    )
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        found = payload(await call(client, "search_quotes"))
    assert [(q["text"], q.get("note")) for q in found["quotes"]] == [
        ("Fear is the mind-killer.", None)
    ]
