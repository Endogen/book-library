"""Reads, loans and quotes of a book (docs/design/book-records.md)."""

import uuid
from datetime import date, datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, StringConstraints, field_validator

from booklib.models.enums import ReadingOutcome
from booklib.schemas.types import OptText

Borrower = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=200)]
QuoteText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=5000)]
Page = Annotated[str, StringConstraints(strip_whitespace=True, max_length=20)] | None


def _not_null(value: object, name: str) -> object:
    if value is None:
        raise ValueError(f"{name} cannot be null")
    return value


class ReadingCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    started_on: date | None = None
    finished_on: date | None = None
    outcome: ReadingOutcome = ReadingOutcome.read
    note: OptText = None


class ReadingUpdate(ReadingCreate):
    outcome: ReadingOutcome | None = None  # type: ignore[assignment]

    @field_validator("outcome", mode="before")
    @classmethod
    def _outcome_not_null(cls, value: object) -> object:
        return _not_null(value, "outcome")


class ReadingOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    book_id: uuid.UUID
    started_on: date | None
    finished_on: date | None
    outcome: ReadingOutcome
    note: str | None
    created_at: datetime
    updated_at: datetime


class LoanCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    borrower: Borrower
    lent_on: date | None = None  # today when left out
    due_on: date | None = None
    note: OptText = None


class LoanUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    borrower: Borrower | None = None
    lent_on: date | None = None
    due_on: date | None = None
    returned_on: date | None = None
    note: OptText = None

    @field_validator("borrower", mode="before")
    @classmethod
    def _borrower_not_null(cls, value: object) -> object:
        return _not_null(value, "borrower")


class LoanOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    book_id: uuid.UUID
    borrower: str
    lent_on: date | None
    due_on: date | None
    returned_on: date | None
    note: str | None
    created_at: datetime
    updated_at: datetime


class QuoteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: QuoteText
    page: Page = None
    note: OptText = None

    @field_validator("page", mode="after")
    @classmethod
    def _blank_page(cls, value: str | None) -> str | None:
        return value or None


class QuoteUpdate(QuoteCreate):
    text: QuoteText | None = None  # type: ignore[assignment]

    @field_validator("text", mode="before")
    @classmethod
    def _text_not_null(cls, value: object) -> object:
        return _not_null(value, "text")


class QuoteOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    book_id: uuid.UUID
    text: str
    page: str | None
    note: str | None
    created_at: datetime
    updated_at: datetime


class BookRef(BaseModel):
    """Enough of a book to name it next to one of its records."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    authors: list[str]
    cover_image_id: uuid.UUID | None


class LoanWithBook(LoanOut):
    book: BookRef


class QuoteWithBook(QuoteOut):
    book: BookRef


class LoanPage(BaseModel):
    items: list[LoanWithBook]
    total: int
    limit: int
    offset: int


class QuotePage(BaseModel):
    items: list[QuoteWithBook]
    total: int
    limit: int
    offset: int
