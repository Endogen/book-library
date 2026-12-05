import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Protocol

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from booklib.models.enums import Availability, Binding, Condition, FileKind, Rarity, ReadStatus
from booklib.schemas.book_records import LoanOut, QuoteOut, ReadingOut
from booklib.schemas.types import (
    BarcodeStr,
    CurrencyCode,
    HexColor,
    Isbn10Str,
    LanguageCode,
    Money,
    OptText,
    OutMoney,
    OutNumber,
    PublishedDate,
    Rating,
    ShortText,
    StrList,
    Title,
)
from booklib.services.isbn import isbn10_to_isbn13, isbn13_to_isbn10

MAX_MM = 1000  # the largest thing anyone shelves is a folio; beyond this is a typo
Millimetres = Annotated[float, Field(gt=0, le=MAX_MM)]


class Dimensions(BaseModel):
    model_config = ConfigDict(extra="forbid")

    height_mm: Millimetres | None = None
    width_mm: Millimetres | None = None
    thickness_mm: Millimetres | None = None


class Identified(Protocol):
    barcode: str | None
    isbn10: str | None

    @property
    def model_fields_set(self) -> set[str]: ...


def reconcile_identifiers(model: Identified) -> None:
    """ISBN-10 and barcode describe the same book: derive whichever one is missing."""
    if model.barcode and "isbn10" not in model.model_fields_set:
        model.isbn10 = isbn13_to_isbn10(model.barcode)
    elif model.isbn10 and not model.barcode and "barcode" not in model.model_fields_set:
        model.barcode = isbn10_to_isbn13(model.isbn10)


class BookCreate(BaseModel):
    """Editable book fields. Everything except ``title`` is optional."""

    model_config = ConfigDict(extra="forbid")

    title: Title
    subtitle: ShortText = None
    authors: StrList = []
    barcode: BarcodeStr = None
    isbn10: Isbn10Str = None
    publisher: ShortText = None
    published_date: PublishedDate = None
    language: LanguageCode = None
    page_count: Annotated[int, Field(ge=0, le=100000)] | None = None
    summary: OptText = None
    series_name: ShortText = None
    series_index: Annotated[Decimal, Field(ge=0, max_digits=8, decimal_places=2)] | None = None
    edition: ShortText = None
    binding: Binding | None = None
    rarity: Rarity | None = None
    rating: Rating | None = None
    cover_image_id: uuid.UUID | None = None
    spine_image_id: uuid.UUID | None = None
    spine_color: HexColor = None
    dimensions: Dimensions | None = None
    tags: StrList = []
    categories: StrList = []
    condition: Condition | None = None
    buy_price: Money | None = None
    buy_currency: CurrencyCode = None
    buy_date: date | None = None
    bought_at: ShortText = None
    is_signed: bool = False
    is_first_edition: bool = False
    read_status: ReadStatus = ReadStatus.unread
    started_date: date | None = None
    read_date: date | None = None
    location: ShortText = None
    lent_to: ShortText = None
    notes: OptText = None
    review: OptText = None
    # Kept only while the book is being read (the reading log clears it otherwise).
    current_page: Annotated[int, Field(ge=0, le=100000)] | None = None
    metadata_source: ShortText = None

    @model_validator(mode="after")
    def _reconcile_identifiers(self) -> "BookCreate":
        reconcile_identifiers(self)
        return self


class BookUpdate(BookCreate):
    """PATCH body: any subset of fields; ``title`` may be omitted but not nulled."""

    # Re-declared optional on purpose (PATCH): subclassing keeps BookCreate's fields and validators.
    title: Title | None = None  # type: ignore[assignment]

    @field_validator("title", mode="before")
    @classmethod
    def _title_not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("title cannot be null")
        return value


class BookSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    subtitle: str | None
    authors: list[str]
    barcode: str | None
    cover_image_id: uuid.UUID | None
    spine_color: str | None
    spine_image_id: uuid.UUID | None
    dimensions: Dimensions | None
    page_count: int | None
    rating: OutNumber | None
    rarity: Rarity | None
    tags: list[str]
    categories: list[str]
    read_status: ReadStatus
    has_file: bool = False
    published_date: str | None
    binding: Binding | None
    # Fields the collection views and list columns need without one request per book.
    series_name: str | None
    series_index: OutNumber | None
    created_at: datetime
    publisher: str | None
    language: str | None
    condition: Condition | None
    is_signed: bool
    is_first_edition: bool
    buy_price: OutMoney | None
    buy_currency: str | None
    live_price: OutMoney | None
    live_currency: str | None
    current_page: int | None


class BookFileMeta(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    book_id: uuid.UUID
    kind: FileKind
    filename: str
    mime: str
    size_bytes: int
    sha256: str
    has_text: bool = False
    created_at: datetime


class PricePoint(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    price: OutMoney | None
    currency: str | None
    availability: Availability
    source: str
    checked_at: datetime


class BookOut(BookSummary):
    """Full book record (``Book`` in ARCHITECTURE.md §5)."""

    isbn10: str | None
    summary: str | None
    edition: str | None
    buy_date: date | None
    bought_at: str | None
    started_date: date | None
    read_date: date | None
    location: str | None
    lent_to: str | None
    notes: str | None
    review: str | None
    live_availability: Availability | None
    live_source: str | None
    live_url: str | None
    live_checked_at: datetime | None
    metadata_source: str | None
    updated_at: datetime
    files: list[BookFileMeta] = []
    price_history: list[PricePoint] = []
    readings: list[ReadingOut] = []
    loans: list[LoanOut] = []
    quotes: list[QuoteOut] = []


class BookPage(BaseModel):
    items: list[BookSummary]
    total: int
    limit: int
    offset: int


def dump_for_orm(data: BookCreate, *, exclude_unset: bool) -> dict[str, Any]:
    """Model -> ORM column values (nested ``Dimensions`` becomes a plain dict)."""
    values = data.model_dump(exclude_unset=exclude_unset)
    if data.dimensions is not None:
        values["dimensions"] = data.dimensions.model_dump(exclude_none=True)
    return values
