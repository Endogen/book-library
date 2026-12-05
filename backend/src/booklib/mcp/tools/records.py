"""A book's reading log, loans and quotes (thin adapters over ``services/reading_log``,
``loans`` and ``quotes``: the same use-cases as ``/api/v1/books/{id}/readings|loans|quotes``).

Loans are private like on the REST side: every loan tool needs a token, even ``list_loans``.
``search_quotes`` is open to anonymous callers when the server allows them (notes hidden).
"""

from datetime import date
from typing import Annotated, Any

from mcp_types import CallToolResult
from pydantic import Field

from booklib.errors import NotFoundError
from booklib.mcp.args import BookIdArg, parse_book_id
from booklib.mcp.context import Context, runtime_of, viewer_for
from booklib.mcp.registry import tool
from booklib.mcp.reply import ActionableError, reply
from booklib.models.enums import ReadingOutcome
from booklib.schemas.book_records import (
    LoanCreate,
    LoanOut,
    LoanUpdate,
    QuoteCreate,
    QuoteOut,
    ReadingCreate,
    ReadingOut,
)
from booklib.services import books, loans, quotes, reading_log

OptDate = Annotated[date | None, Field(description="YYYY-MM-DD")]


def _view(record: ReadingOut | LoanOut | QuoteOut) -> dict[str, Any]:
    return record.model_dump(mode="json", exclude={"book_id", "created_at", "updated_at"})


@tool("Log a read of a book", requires_token=True)
async def add_reading(
    ctx: Context,
    book_id: BookIdArg,
    finished_on: OptDate = None,
    started_on: OptDate = None,
    outcome: Annotated[
        ReadingOutcome, Field(description="read (default), abandoned, or reading (going on now)")
    ] = ReadingOutcome.read,
    note: Annotated[str | None, Field(description="Private note about this read")] = None,
) -> CallToolResult:
    """Add one read to a book's reading log: a past read ("I read it in 2015 too"), a read given
    up, or a read going on now. The book's read_status and dates then follow its latest read.

    For the usual "I started / finished this book" use set_reading_status instead; it opens and
    closes reads by itself. A book can have only one read going on."""
    book_uuid = parse_book_id(book_id)
    body = ReadingCreate(started_on=started_on, finished_on=finished_on, outcome=outcome, note=note)
    async with runtime_of(ctx).session() as session:
        book = await books.get_book(session, book_uuid)
        reading = ReadingOut.model_validate(await reading_log.add(session, book, body))
        total = len(await reading_log.readings_of(session, book_uuid))
    return reply(
        f"Logged a read of '{book.title}' ({total} in its log)",
        reading=_view(reading),
        read_status=book.read_status.value,
    )


@tool("Lend a book", requires_token=True)
async def lend_book(
    ctx: Context,
    book_id: BookIdArg,
    borrower: Annotated[str, Field(min_length=1, max_length=200, description="Who borrows it")],
    lent_on: Annotated[date | None, Field(description="YYYY-MM-DD; default today")] = None,
    due_on: Annotated[
        date | None, Field(description="When it should come back, YYYY-MM-DD")
    ] = None,
    note: Annotated[str | None, Field(description="Private note")] = None,
) -> CallToolResult:
    """Record that the owner lent a book to someone (today unless lent_on is given), with an
    optional date it should come back.

    Fails with already_lent while the book is out; call return_book first."""
    book_uuid = parse_book_id(book_id)
    body = LoanCreate(borrower=borrower, lent_on=lent_on, due_on=due_on, note=note)
    async with runtime_of(ctx).session() as session:
        book = await books.get_book(session, book_uuid)
        loan = LoanOut.model_validate(await loans.add(session, book, body))
    return reply(f"'{book.title}' is lent to {loan.borrower}", loan=_view(loan))


@tool("Mark a lent book returned", idempotent=True, requires_token=True)
async def return_book(
    ctx: Context,
    book_id: BookIdArg,
    returned_on: Annotated[date | None, Field(description="YYYY-MM-DD; default today")] = None,
) -> CallToolResult:
    """Mark the book's open loan returned (today unless returned_on is given).

    Use when the user says a borrowed book came back. Fails when the book is not lent to anyone;
    list_loans shows what is out."""
    book_uuid = parse_book_id(book_id)
    async with runtime_of(ctx).session() as session:
        book = await books.get_book(session, book_uuid)
        open_loan = next(
            (x for x in await loans.loans_of(session, book_uuid) if x.returned_on is None), None
        )
        if open_loan is None:
            raise ActionableError(
                f"'{book.title}' is not lent to anyone",
                next_step="call list_loans to see what is out",
            )
        patch = LoanUpdate(returned_on=returned_on or date.today())
        loan = LoanOut.model_validate(await loans.update(session, book, open_loan.id, patch))
    return reply(f"'{book.title}' is back from {loan.borrower}", loan=_view(loan))


@tool("List loans", read_only=True, requires_token=True)
async def list_loans(
    ctx: Context,
    open: Annotated[
        bool | None, Field(description="true: lent now (default); false: returned; null: all")
    ] = True,
    limit: Annotated[int, Field(ge=1, le=200, description="At most this many")] = 50,
) -> CallToolResult:
    """Who has which book: open loans first (overdue first, then the longest out), returned ones
    newest first. Use to answer "who has my copy of ..." or "what is overdue"."""
    async with runtime_of(ctx).session() as session:
        items, total = await loans.list_loans(session, open, limit, 0)
    today = date.today()
    overdue = sum(
        1 for item in items if item.returned_on is None and item.due_on and item.due_on < today
    )
    rows = [
        {
            **_view(item),
            "book": {
                "id": str(item.book.id),
                "title": item.book.title,
                "authors": item.book.authors,
            },
        }
        for item in items
    ]
    return reply(f"{total} loan(s), {overdue} overdue", total=total, loans=rows)


@tool("Add a quote from a book", requires_token=True)
async def add_quote(
    ctx: Context,
    book_id: BookIdArg,
    text: Annotated[str, Field(min_length=1, max_length=5000, description="The passage, verbatim")],
    page: Annotated[
        str | None, Field(max_length=20, description="Page, e.g. '42' or 'xii'")
    ] = None,
    note: Annotated[str | None, Field(description="Private note")] = None,
) -> CallToolResult:
    """Keep a passage from a book, with its page, verbatim as the user gives it.

    Quotes are public like the book (a note on the quote stays private). Use search_quotes to
    find them again."""
    book_uuid = parse_book_id(book_id)
    async with runtime_of(ctx).session() as session:
        book = await books.get_book(session, book_uuid)
        quote = QuoteOut.model_validate(
            await quotes.add(session, book, QuoteCreate(text=text, page=page, note=note))
        )
    return reply(f"Quote kept from '{book.title}'", quote=_view(quote))


@tool("Search quotes", read_only=True)
async def search_quotes(
    ctx: Context,
    q: Annotated[str | None, Field(description="Words that must all be in the quote")] = None,
    book_id: Annotated[str | None, Field(description="Only this book's quotes")] = None,
    limit: Annotated[int, Field(ge=1, le=200, description="At most this many")] = 20,
) -> CallToolResult:
    """Find kept quotes, newest first: every word of q must be in the quote (case and accents
    ignored), optionally only one book's. Notes on quotes are shown to the owner only."""
    book_uuid = parse_book_id(book_id) if book_id else None
    async with runtime_of(ctx).session() as session:
        if book_uuid is not None:
            try:
                await books.get_book(session, book_uuid)
            except NotFoundError as error:
                raise ActionableError(
                    str(error), next_step="call search_books to find the id"
                ) from error
        items, total = await quotes.search(
            session, viewer_for(ctx), q=q, book_id=book_uuid, limit=limit, offset=0
        )
    rows = [
        {**_view(item), "book": {"id": str(item.book.id), "title": item.book.title}}
        for item in items
    ]
    return reply(f"{total} quote(s)", total=total, quotes=rows)
