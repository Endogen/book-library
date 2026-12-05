"""What the owner records about one book over time: its reads, its loans and quotes from it
(docs/design/book-records.md). ``books.read_status`` / dates and ``books.lent_to`` mirror the
latest read and the open loan (``services.reading_log``, ``services.loans``)."""

import uuid
from datetime import date, datetime

from sqlalchemy import ForeignKey, func, text
from sqlalchemy.orm import Mapped, mapped_column

from booklib.models.base import Base, pg_enum
from booklib.models.enums import ReadingOutcome


def _id() -> Mapped[uuid.UUID]:
    return mapped_column(
        primary_key=True, default=uuid.uuid4, server_default=text("gen_random_uuid()")
    )


class Reading(Base):
    """One read of a book. At most one per book is open (``outcome = reading``)."""

    __tablename__ = "readings"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = _id()
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"))
    started_on: Mapped[date | None]
    finished_on: Mapped[date | None]
    outcome: Mapped[ReadingOutcome] = mapped_column(pg_enum(ReadingOutcome, "reading_outcome"))
    note: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Loan(Base):
    """The book lent to someone. At most one per book is open (``returned_on`` null)."""

    __tablename__ = "loans"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = _id()
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"))
    borrower: Mapped[str]
    lent_on: Mapped[date | None]
    due_on: Mapped[date | None]
    returned_on: Mapped[date | None]
    note: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())


class Quote(Base):
    """A passage from the book; ``page`` is free text ("42", "xii", "42-43")."""

    __tablename__ = "quotes"
    __mapper_args__ = {"eager_defaults": True}

    id: Mapped[uuid.UUID] = _id()
    book_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("books.id", ondelete="CASCADE"))
    text: Mapped[str]
    page: Mapped[str | None]
    note: Mapped[str | None]
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(server_default=func.now(), onupdate=func.now())
