"""A book's reads, loans and quotes (thin: logic in ``services/reading_log``, ``loans``,
``quotes``). Every write is owner-only; a child id of another book is 404."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Query, Response

from booklib.api.deps import AuthDep, SessionDep, ViewerDep
from booklib.schemas.book_records import (
    LoanCreate,
    LoanOut,
    LoanPage,
    LoanUpdate,
    QuoteCreate,
    QuoteOut,
    QuotePage,
    QuoteUpdate,
    ReadingCreate,
    ReadingOut,
    ReadingUpdate,
)
from booklib.services import books, loans, quotes, reading_log

router = APIRouter(tags=["book records"])
owner = APIRouter(prefix="/books/{book_id}", tags=["book records"], dependencies=[AuthDep])

Limit = Annotated[int, Query(ge=1, le=500)]
Offset = Annotated[int, Query(ge=0)]


@owner.post("/readings", response_model=ReadingOut, status_code=201)
async def add_reading(book_id: uuid.UUID, body: ReadingCreate, session: SessionDep) -> ReadingOut:
    """Log a read (a past one, or `outcome: reading` to start one). The book's `read_status`,
    `started_date` and `read_date` then mirror its latest read. `409 reading_open` when the book
    is already being read; `422 invalid_dates` / `open_read_finished`."""
    book = await books.get_book(session, book_id)
    return ReadingOut.model_validate(await reading_log.add(session, book, body))


@owner.patch("/readings/{reading_id}", response_model=ReadingOut)
async def update_reading(
    book_id: uuid.UUID, reading_id: uuid.UUID, body: ReadingUpdate, session: SessionDep
) -> ReadingOut:
    book = await books.get_book(session, book_id)
    return ReadingOut.model_validate(await reading_log.update(session, book, reading_id, body))


@owner.delete("/readings/{reading_id}", status_code=204)
async def delete_reading(
    book_id: uuid.UUID, reading_id: uuid.UUID, session: SessionDep
) -> Response:
    await reading_log.remove(session, await books.get_book(session, book_id), reading_id)
    return Response(status_code=204)


@owner.post("/loans", response_model=LoanOut, status_code=201)
async def lend_book(book_id: uuid.UUID, body: LoanCreate, session: SessionDep) -> LoanOut:
    """Lend the book (`lent_on` today unless given). `lent_to` then names the borrower.
    `409 already_lent` (with `loan_id`) while another loan is open."""
    book = await books.get_book(session, book_id)
    return LoanOut.model_validate(await loans.add(session, book, body))


@owner.patch("/loans/{loan_id}", response_model=LoanOut)
async def update_loan(
    book_id: uuid.UUID, loan_id: uuid.UUID, body: LoanUpdate, session: SessionDep
) -> LoanOut:
    """Edit a loan; `returned_on` set marks the book returned, null lends it again."""
    book = await books.get_book(session, book_id)
    return LoanOut.model_validate(await loans.update(session, book, loan_id, body))


@owner.delete("/loans/{loan_id}", status_code=204)
async def delete_loan(book_id: uuid.UUID, loan_id: uuid.UUID, session: SessionDep) -> Response:
    await loans.remove(session, await books.get_book(session, book_id), loan_id)
    return Response(status_code=204)


@owner.post("/quotes", response_model=QuoteOut, status_code=201)
async def add_quote(book_id: uuid.UUID, body: QuoteCreate, session: SessionDep) -> QuoteOut:
    book = await books.get_book(session, book_id)
    return QuoteOut.model_validate(await quotes.add(session, book, body))


@owner.patch("/quotes/{quote_id}", response_model=QuoteOut)
async def update_quote(
    book_id: uuid.UUID, quote_id: uuid.UUID, body: QuoteUpdate, session: SessionDep
) -> QuoteOut:
    book = await books.get_book(session, book_id)
    return QuoteOut.model_validate(await quotes.update(session, book, quote_id, body))


@owner.delete("/quotes/{quote_id}", status_code=204)
async def delete_quote(book_id: uuid.UUID, quote_id: uuid.UUID, session: SessionDep) -> Response:
    await quotes.remove(session, await books.get_book(session, book_id), quote_id)
    return Response(status_code=204)


@router.get("/loans", response_model=LoanPage, dependencies=[AuthDep])
async def list_loans(
    session: SessionDep,
    open: Annotated[bool | None, Query(description="true: lent now; false: returned")] = None,
    limit: Limit = 100,
    offset: Offset = 0,
) -> LoanPage:
    """Loans across the library, owner only: open ones first (overdue first, then the longest
    out), returned ones newest first."""
    items, total = await loans.list_loans(session, open, limit, offset)
    return LoanPage(items=items, total=total, limit=limit, offset=offset)


@router.get("/quotes", response_model=QuotePage)
async def search_quotes(
    session: SessionDep,
    viewer: ViewerDep,
    q: Annotated[str | None, Query(max_length=200)] = None,
    book_id: uuid.UUID | None = None,
    limit: Limit = 50,
    offset: Offset = 0,
) -> QuotePage:
    """Quotes newest first; every word of `q` is in the text (case and accents ignored).
    Public; notes are null for visitors."""
    items, total = await quotes.search(
        session, viewer, q=q, book_id=book_id, limit=limit, offset=offset
    )
    return QuotePage(items=items, total=total, limit=limit, offset=offset)


router.include_router(owner)
