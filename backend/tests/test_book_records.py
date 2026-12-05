"""A book's reading log, loans, quotes and review (docs/design/book-records.md)."""

from datetime import date, timedelta
from typing import Any

import httpx

from tests.helpers import create_book

BOOKS = "/api/v1/books"
TODAY = date.today()


def days_ago(days: int) -> str:
    return (TODAY - timedelta(days=days)).isoformat()


async def book(http: httpx.AsyncClient, book_id: str) -> dict[str, Any]:
    response = await http.get(f"{BOOKS}/{book_id}")
    assert response.status_code == 200, response.text
    return response.json()


async def patch(http: httpx.AsyncClient, book_id: str, **fields: Any) -> dict[str, Any]:
    response = await http.patch(f"{BOOKS}/{book_id}", json=fields)
    assert response.status_code == 200, response.text
    return response.json()


async def post(http: httpx.AsyncClient, url: str, status: int = 201, **body: Any) -> dict[str, Any]:
    response = await http.post(url, json=body)
    assert response.status_code == status, response.text
    return response.json()


def mirrored(record: dict[str, Any]) -> tuple[Any, ...]:
    return record["read_status"], record["started_date"], record["read_date"]


def outcomes(record: dict[str, Any]) -> list[str]:
    return [r["outcome"] for r in record["readings"]]


# --- review and current page


async def test_review_and_current_page_round_trip(auth: httpx.AsyncClient) -> None:
    created = await create_book(
        auth, title="Dune", review="  Sand, spice, politics. ", read_status="reading"
    )
    assert created["review"] == "Sand, spice, politics."
    updated = await patch(auth, created["id"], current_page=120)
    assert updated["current_page"] == 120
    listed = (await auth.get(BOOKS)).json()["items"][0]
    assert listed["current_page"] == 120


async def test_current_page_only_lives_while_reading(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune", current_page=50)
    assert created["current_page"] is None  # unread: no open read to hold a position
    await patch(auth, created["id"], read_status="reading", current_page=80)
    finished = await patch(auth, created["id"], read_status="read")
    assert finished["current_page"] is None


# --- the reading log mirrors into the book's own fields


async def test_reading_status_writes_become_the_log(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    assert created["readings"] == []
    started = await patch(auth, created["id"], read_status="reading", started_date=days_ago(10))
    assert outcomes(started) == ["reading"]
    assert started["readings"][0]["started_on"] == days_ago(10)
    finished = await patch(auth, created["id"], read_status="read", read_date=days_ago(1))
    assert outcomes(finished) == ["read"]
    assert mirrored(finished) == ("read", days_ago(10), days_ago(1))
    # the form's date fields edit the latest read, they do not add one
    edited = await patch(auth, created["id"], read_date=days_ago(2))
    assert outcomes(edited) == ["read"]
    assert edited["readings"][0]["finished_on"] == days_ago(2)


async def test_a_re_read_keeps_the_first_read(auth: httpx.AsyncClient) -> None:
    created = await create_book(
        auth, title="Dune", read_status="read", started_date=days_ago(400), read_date=days_ago(380)
    )
    back_on_the_pile = await patch(auth, created["id"], read_status="unread")
    assert back_on_the_pile["read_status"] == "unread"
    assert outcomes(back_on_the_pile) == ["read"]  # history stays
    await patch(auth, created["id"], read_status="reading", started_date=days_ago(5))
    again = await patch(auth, created["id"], read_status="read", read_date=TODAY.isoformat())
    assert outcomes(again) == ["read", "read"]
    assert mirrored(again) == ("read", days_ago(5), TODAY.isoformat())


async def test_unread_drops_only_a_read_started_by_mistake(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune", read_status="reading")
    reset = await patch(auth, created["id"], read_status="unread")
    assert reset["readings"] == []
    assert mirrored(reset) == ("unread", None, None)


async def test_starting_without_a_date_is_the_current_read_after_a_dated_one(
    auth: httpx.AsyncClient,
) -> None:
    created = await create_book(
        auth, title="Dune", read_status="read", started_date="2015-03-01", read_date="2015-04-01"
    )
    await patch(auth, created["id"], read_status="unread")
    started = await patch(auth, created["id"], read_status="reading")
    assert outcomes(started) == ["read", "reading"]
    assert started["read_status"] == "reading"


async def test_logging_reads_directly(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    url = f"{BOOKS}/{created['id']}/readings"
    past = await post(
        auth, url, started_on="2015-03-01", finished_on="2015-04-01", note="On holiday"
    )
    assert past["outcome"] == "read"
    assert past["note"] == "On holiday"
    record = await book(auth, created["id"])
    assert mirrored(record) == ("read", "2015-03-01", "2015-04-01")

    current = await post(auth, url, outcome="reading", started_on=days_ago(3))
    record = await book(auth, created["id"])
    assert record["read_status"] == "reading"

    await post(auth, url, 409, outcome="reading")  # one open read at a time
    gave_up = await auth.patch(
        f"{url}/{current['id']}", json={"outcome": "abandoned", "finished_on": days_ago(1)}
    )
    assert gave_up.status_code == 200, gave_up.text
    record = await book(auth, created["id"])
    assert mirrored(record) == ("abandoned", days_ago(3), days_ago(1))

    assert (await auth.delete(f"{url}/{current['id']}")).status_code == 204
    record = await book(auth, created["id"])
    assert mirrored(record) == ("read", "2015-03-01", "2015-04-01")


async def test_an_older_read_added_later_does_not_become_the_latest(
    auth: httpx.AsyncClient,
) -> None:
    created = await create_book(auth, title="Dune", read_status="read", read_date=days_ago(10))
    await post(
        auth, f"{BOOKS}/{created['id']}/readings", started_on="2001-01-01", finished_on="2001-02-01"
    )
    record = await book(auth, created["id"])
    assert [r["finished_on"] for r in record["readings"]] == ["2001-02-01", days_ago(10)]
    assert record["read_date"] == days_ago(10)


async def test_reading_dates_and_rules_are_checked(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    url = f"{BOOKS}/{created['id']}/readings"
    backwards = await post(auth, url, 422, started_on="2020-02-01", finished_on="2020-01-01")
    assert backwards["error"]["code"] == "invalid_dates"
    open_and_done = await post(auth, url, 422, outcome="reading", finished_on="2020-01-01")
    assert open_and_done["error"]["code"] == "open_read_finished"
    stray = await post(auth, url, 422, outcome="read", rating=5)
    assert stray["error"]["code"] == "validation_error"


async def test_a_child_of_another_book_is_not_found(auth: httpx.AsyncClient) -> None:
    first = await create_book(auth, title="Dune")
    second = await create_book(auth, title="Emma")
    reading = await post(auth, f"{BOOKS}/{first['id']}/readings", finished_on="2020-01-01")
    response = await auth.delete(f"{BOOKS}/{second['id']}/readings/{reading['id']}")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "reading_not_found"


# --- loans


async def test_lending_and_returning(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    url = f"{BOOKS}/{created['id']}/loans"
    loan = await post(auth, url, borrower="Anna", due_on=days_ago(-14))
    assert loan["lent_on"] == TODAY.isoformat()
    assert (await book(auth, created["id"]))["lent_to"] == "Anna"

    conflict = await post(auth, url, 409, borrower="Ben")
    assert conflict["error"]["code"] == "already_lent"
    assert conflict["error"]["details"]["loan_id"] == loan["id"]

    returned = await auth.patch(f"{url}/{loan['id']}", json={"returned_on": TODAY.isoformat()})
    assert returned.status_code == 200, returned.text
    record = await book(auth, created["id"])
    assert record["lent_to"] is None
    assert [entry["borrower"] for entry in record["loans"]] == ["Anna"]

    again = await post(auth, url, borrower="Ben", lent_on=TODAY.isoformat())
    reopened = await auth.patch(f"{url}/{loan['id']}", json={"returned_on": None})
    assert reopened.status_code == 409  # Ben has it now
    assert (await book(auth, created["id"]))["lent_to"] == "Ben"
    assert again["borrower"] == "Ben"


async def test_loan_dates_are_checked(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    url = f"{BOOKS}/{created['id']}/loans"
    due_before = await post(
        auth, url, 422, borrower="Anna", lent_on="2026-02-01", due_on="2026-01-01"
    )
    assert due_before["error"]["code"] == "invalid_dates"
    await post(auth, url, 422, borrower="  ")


async def test_the_lent_to_field_becomes_loans(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune", lent_to="Anna")
    assert [(entry["borrower"], entry["lent_on"]) for entry in created["loans"]] == [
        ("Anna", TODAY.isoformat())
    ]
    renamed = await patch(auth, created["id"], lent_to="Anne")  # a typo fix, not a new loan
    assert [entry["borrower"] for entry in renamed["loans"]] == ["Anne"]
    back = await patch(auth, created["id"], lent_to=None)
    assert back["lent_to"] is None
    assert back["loans"][0]["returned_on"] == TODAY.isoformat()


async def test_open_loans_overdue_first(auth: httpx.AsyncClient) -> None:
    calm = await create_book(auth, title="Calm")
    late = await create_book(auth, title="Late")
    done = await create_book(auth, title="Done")
    await post(auth, f"{BOOKS}/{calm['id']}/loans", borrower="Anna", lent_on=days_ago(30))
    await post(
        auth, f"{BOOKS}/{late['id']}/loans", borrower="Ben", lent_on=days_ago(5), due_on=days_ago(1)
    )
    old = await post(auth, f"{BOOKS}/{done['id']}/loans", borrower="Cleo", lent_on=days_ago(90))
    await auth.patch(f"{BOOKS}/{done['id']}/loans/{old['id']}", json={"returned_on": days_ago(60)})

    open_loans = (await auth.get("/api/v1/loans", params={"open": "true"})).json()
    assert [item["book"]["title"] for item in open_loans["items"]] == ["Late", "Calm"]
    assert open_loans["total"] == 2
    everything = (await auth.get("/api/v1/loans")).json()
    assert [item["borrower"] for item in everything["items"]] == ["Ben", "Anna", "Cleo"]

    on_loan = (await auth.get(BOOKS, params={"on_loan": "true"})).json()
    assert sorted(item["title"] for item in on_loan["items"]) == ["Calm", "Late"]
    at_home = (await auth.get(BOOKS, params={"on_loan": "false"})).json()
    assert [item["title"] for item in at_home["items"]] == ["Done"]


# --- quotes


async def test_quotes(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune")
    url = f"{BOOKS}/{created['id']}/quotes"
    first = await post(auth, url, text="Fear is the mind-killer.", page="8", note="Litany")
    await post(auth, url, text="The spice must flow.")
    record = await book(auth, created["id"])
    assert [q["text"] for q in record["quotes"]] == [
        "Fear is the mind-killer.",
        "The spice must flow.",
    ]

    edited = await auth.patch(f"{url}/{first['id']}", json={"page": "8-9"})
    assert edited.json()["page"] == "8-9"
    assert (await auth.patch(f"{url}/{first['id']}", json={"text": None})).status_code == 422
    await post(auth, url, 422, text="")

    found = (await auth.get("/api/v1/quotes", params={"q": "MIND killer"})).json()
    assert [item["text"] for item in found["items"]] == ["Fear is the mind-killer."]
    assert found["items"][0]["book"]["title"] == "Dune"

    assert (await auth.delete(f"{url}/{first['id']}")).status_code == 204
    assert [q["text"] for q in (await book(auth, created["id"]))["quotes"]] == [
        "The spice must flow."
    ]


async def test_quote_search_ignores_accents(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Les Misérables")
    await post(
        auth, f"{BOOKS}/{created['id']}/quotes", text="Même la nuit la plus sombre prendra fin."
    )
    found = (await auth.get("/api/v1/quotes", params={"q": "meme la nuit"})).json()
    assert found["total"] == 1


# --- what a visitor sees


async def test_visitors_see_the_log_quotes_and_review_but_not_the_private_parts(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    created = await create_book(auth, title="Dune", review="A classic.", lent_to="Anna")
    await post(
        auth, f"{BOOKS}/{created['id']}/readings", finished_on="2020-01-01", note="private thought"
    )
    await post(
        auth, f"{BOOKS}/{created['id']}/quotes", text="Fear is the mind-killer.", note="private too"
    )

    seen = await book(anonymous, created["id"])
    assert seen["review"] == "A classic."
    assert [(r["finished_on"], r["note"]) for r in seen["readings"]] == [("2020-01-01", None)]
    assert [(q["text"], q["note"]) for q in seen["quotes"]] == [("Fear is the mind-killer.", None)]
    assert seen["loans"] == []
    assert seen["lent_to"] is None

    quotes = (await anonymous.get("/api/v1/quotes")).json()
    assert [item["note"] for item in quotes["items"]] == [None]
    assert (await anonymous.get("/api/v1/loans")).status_code == 401
    filtered = await anonymous.get(BOOKS, params={"on_loan": "true"})
    assert filtered.status_code == 403
    assert filtered.json()["error"]["code"] == "owner_only"


async def test_child_writes_are_owner_only(
    auth: httpx.AsyncClient, anonymous: httpx.AsyncClient
) -> None:
    created = await create_book(auth, title="Dune")
    for kind, body in (
        ("readings", {"finished_on": "2020-01-01"}),
        ("loans", {"borrower": "x"}),
        ("quotes", {"text": "x"}),
    ):
        response = await anonymous.post(f"{BOOKS}/{created['id']}/{kind}", json=body)
        assert response.status_code == 401, kind


async def test_deleting_a_book_deletes_its_records(auth: httpx.AsyncClient) -> None:
    created = await create_book(auth, title="Dune", lent_to="Anna", read_status="read")
    await post(auth, f"{BOOKS}/{created['id']}/quotes", text="x")
    assert (await auth.delete(f"{BOOKS}/{created['id']}")).status_code == 204
    assert (await auth.get("/api/v1/loans")).json()["total"] == 0
    assert (await auth.get("/api/v1/quotes")).json()["total"] == 0
