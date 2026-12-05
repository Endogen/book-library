"""Who has the book, since when, until when (docs/design/book-records.md).

``books.lent_to`` mirrors the open loan's borrower (``mirror``); writing it (the book form,
``PATCH /books``, imports) becomes a change to the loans in ``apply_lent_to``."""

import uuid
from datetime import date
from typing import Any

from sqlalchemy import case, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import ConflictError, NotFoundError, ValidationFailed
from booklib.models import Book, Loan
from booklib.schemas.book_records import BookRef, LoanCreate, LoanUpdate, LoanWithBook


async def loans_of(session: AsyncSession, book_id: uuid.UUID) -> list[Loan]:
    rows = await session.scalars(
        select(Loan)
        .where(Loan.book_id == book_id)
        .order_by(Loan.lent_on.asc().nulls_first(), Loan.created_at)
    )
    return list(rows)


async def _open_loan(
    session: AsyncSession, book_id: uuid.UUID, exclude: uuid.UUID | None = None
) -> Loan | None:
    statement = select(Loan).where(Loan.book_id == book_id, Loan.returned_on.is_(None))
    if exclude is not None:
        statement = statement.where(Loan.id != exclude)
    with session.no_autoflush:  # before the unique index sees a second open loan
        return (await session.scalars(statement)).first()


async def mirror(session: AsyncSession, book: Book) -> None:
    await session.flush()
    open_loan = await _open_loan(session, book.id)
    book.lent_to = open_loan.borrower if open_loan else None


async def apply_lent_to(session: AsyncSession, book: Book, borrower: str | None) -> None:
    """A name with no open loan lends the book today; another name renames the open loan's
    borrower (a typo fix); null returns it today. ``book`` must be flushed."""
    open_loan = await _open_loan(session, book.id)
    if borrower and open_loan is None:
        session.add(Loan(book_id=book.id, borrower=borrower, lent_on=date.today()))
    elif borrower and open_loan is not None:
        open_loan.borrower = borrower
    elif open_loan is not None:
        open_loan.returned_on = date.today()
    await mirror(session, book)


def _check_dates(loan: Loan) -> None:
    for name, later in (("due_on", loan.due_on), ("returned_on", loan.returned_on)):
        if loan.lent_on and later and later < loan.lent_on:
            raise ValidationFailed(
                f"{name} {later} is before lent_on {loan.lent_on}", code="invalid_dates"
            )


async def _guard_one_open(session: AsyncSession, loan: Loan) -> None:
    if loan.returned_on is not None:
        return
    other = await _open_loan(session, loan.book_id, exclude=loan.id)
    if other is not None:
        raise ConflictError(
            f"The book is lent to {other.borrower}; mark it returned first",
            code="already_lent",
            details={"loan_id": str(other.id)},
        )


def _not_found() -> NotFoundError:
    return NotFoundError("Loan not found", code="loan_not_found")


async def _get(session: AsyncSession, book_id: uuid.UUID, loan_id: uuid.UUID) -> Loan:
    loan = await session.get(Loan, loan_id)
    if loan is None or loan.book_id != book_id:
        raise _not_found()
    return loan


async def _save(session: AsyncSession, book: Book, loan: Loan) -> Loan:
    await mirror(session, book)
    await session.commit()
    await session.refresh(loan)
    return loan


async def add(session: AsyncSession, book: Book, data: LoanCreate) -> Loan:
    values = data.model_dump()
    loan = Loan(book_id=book.id, **{**values, "lent_on": values["lent_on"] or date.today()})
    _check_dates(loan)
    await _guard_one_open(session, loan)
    session.add(loan)
    return await _save(session, book, loan)


async def update(session: AsyncSession, book: Book, loan_id: uuid.UUID, patch: LoanUpdate) -> Loan:
    loan = await _get(session, book.id, loan_id)
    with session.no_autoflush:
        for field, value in patch.model_dump(exclude_unset=True).items():
            setattr(loan, field, value)
        _check_dates(loan)
        await _guard_one_open(session, loan)
    return await _save(session, book, loan)


async def remove(session: AsyncSession, book: Book, loan_id: uuid.UUID) -> None:
    await session.delete(await _get(session, book.id, loan_id))
    await mirror(session, book)
    await session.commit()


def _list_order(today: date) -> list[Any]:
    is_open = Loan.returned_on.is_(None)
    overdue = is_open & Loan.due_on.is_not(None) & (Loan.due_on < today)
    return [
        case((is_open, 0), else_=1),
        case((overdue, 0), else_=1),
        case((is_open, Loan.lent_on), else_=None).asc().nulls_first(),
        Loan.returned_on.desc(),
        Loan.created_at,
    ]


async def list_loans(
    session: AsyncSession, open_only: bool | None, limit: int, offset: int
) -> tuple[list[LoanWithBook], int]:
    """Open loans first (overdue first, then the longest out); returned ones newest first."""
    conditions = []
    if open_only is not None:
        conditions.append(
            Loan.returned_on.is_(None) if open_only else Loan.returned_on.is_not(None)
        )
    total = await session.scalar(select(func.count()).select_from(Loan).where(*conditions))
    statement = (
        select(Loan, Book)
        .join(Book, Book.id == Loan.book_id)
        .where(*conditions)
        .order_by(*_list_order(date.today()))
        .limit(limit)
        .offset(offset)
    )
    items = [
        LoanWithBook.model_validate({**_columns(loan), "book": BookRef.model_validate(book)})
        for loan, book in (await session.execute(statement)).all()
    ]
    return items, total or 0


def _columns(row: Loan) -> dict[str, Any]:
    return {column.key: getattr(row, column.key) for column in Loan.__table__.columns}


async def reconcile(session: AsyncSession, book: Book) -> None:
    """Make the loans agree with ``lent_to`` (an archive from before loans existed): an open loan
    for the name, since unknown; none when the field is empty."""
    open_loan = await _open_loan(session, book.id)
    if book.lent_to and open_loan is None:
        session.add(Loan(book_id=book.id, borrower=book.lent_to))
    elif book.lent_to and open_loan is not None:
        open_loan.borrower = book.lent_to
    elif open_loan is not None:
        open_loan.returned_on = date.today()
    await mirror(session, book)
