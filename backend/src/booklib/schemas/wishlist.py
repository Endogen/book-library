"""Wishlist request and response models (books the owner wants but does not own yet)."""

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from booklib.models.enums import Availability, Binding, WishPriority
from booklib.schemas.book import BookUpdate, reconcile_identifiers
from booklib.schemas.lookup import ProviderAnswer, ProviderFailure
from booklib.schemas.types import (
    BarcodeStr,
    CurrencyCode,
    Isbn10Str,
    LanguageCode,
    Money,
    OptText,
    OutMoney,
    OutNumber,
    PublishedDate,
    ShortText,
    StrList,
    Title,
)


class WishFields(BaseModel):
    """What the owner can set on a wished book. Book metadata mirrors ``BookCreate``."""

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
    categories: StrList = []
    binding: Binding | None = None
    cover_image_id: uuid.UUID | None = None
    metadata_source: ShortText = None
    priority: WishPriority = WishPriority.medium
    notes: OptText = None
    target_price: Money | None = Field(default=None, description="The most you would pay")
    target_currency: CurrencyCode = None
    list_price: Money | None = Field(default=None, description="Publisher / provider list price")
    list_currency: CurrencyCode = None

    @model_validator(mode="after")
    def _reconcile_identifiers(self) -> "WishFields":
        reconcile_identifiers(self)
        return self


class WishCreate(WishFields):
    cover_url: Annotated[str, Field(min_length=8, max_length=2000)] | None = Field(
        default=None,
        description="A cover to download (e.g. a lookup candidate's `cover_url`); "
        "skipped when it cannot be fetched. Ignored when `cover_image_id` is set.",
    )


class WishUpdate(WishFields):
    """PATCH body: any subset of fields; ``title`` may be omitted but not nulled."""

    # Re-declared optional on purpose (PATCH), like ``BookUpdate``.
    title: Title | None = None  # type: ignore[assignment]
    priority: WishPriority | None = None  # type: ignore[assignment]

    @field_validator("title", "priority", mode="before")
    @classmethod
    def _not_null(cls, value: object) -> object:
        if value is None:
            raise ValueError("cannot be null")
        return value


class WishOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    title: str
    subtitle: str | None
    authors: list[str]
    barcode: str | None
    isbn10: str | None
    publisher: str | None
    published_date: str | None
    language: str | None
    page_count: int | None
    summary: str | None
    series_name: str | None
    series_index: OutNumber | None
    categories: list[str]
    binding: Binding | None
    cover_image_id: uuid.UUID | None
    metadata_source: str | None
    priority: WishPriority
    notes: str | None
    target_price: OutMoney | None
    target_currency: str | None
    list_price: OutMoney | None
    list_currency: str | None
    live_price: OutMoney | None
    live_currency: str | None
    live_availability: Availability | None
    live_source: str | None
    live_url: str | None
    live_checked_at: datetime | None
    created_at: datetime
    updated_at: datetime
    owned_book_id: uuid.UUID | None = Field(
        default=None,
        description="A book in the collection that is this one (same barcode; without a "
        "barcode, same title and first author): it was bought or added meanwhile",
    )


class WishPage(BaseModel):
    items: list[WishOut]
    total: int
    limit: int
    offset: int


class WishAcquire(BaseModel):
    """ "Mark as bought": the purchase; every book field comes from the wished item."""

    model_config = ConfigDict(extra="forbid")

    buy_price: Money | None = None
    buy_currency: CurrencyCode = None
    buy_date: date | None = None
    bought_at: ShortText = None
    extra: BookUpdate | None = Field(
        default=None,
        description="Book fields that override / add to the wished item's (condition, tags ...)",
    )


class WishMatch(BaseModel):
    id: uuid.UUID
    title: str
    authors: list[str]
    barcode: str | None
    match: Literal["barcode", "title"] = Field(
        description="`barcode`: the same edition; `title`: same title and first author"
    )


class WishMatches(BaseModel):
    owned: list[WishMatch]
    wished: list[WishMatch]


class WishLiveRefresh(BaseModel):
    item: WishOut
    answered: list[ProviderAnswer]
    no_data: list[str]
    failed: list[ProviderFailure]
