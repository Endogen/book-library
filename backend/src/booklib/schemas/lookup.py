import uuid
from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field

from booklib.models.enums import Availability
from booklib.schemas.book import BookUpdate
from booklib.schemas.candidate import BookCandidate
from booklib.schemas.types import OutMoney


class ProviderResult(BaseModel):
    provider: str
    ok: bool = Field(
        description="False when the provider failed; a clean miss is ok + no candidate"
    )
    error: str | None = None
    candidate: BookCandidate | None = None


class BarcodeLookup(BaseModel):
    code: str
    normalised_code: str
    results: list[ProviderResult]
    default_provider: str | None
    duplicate_book_id: uuid.UUID | None = Field(description="Set when the barcode is already owned")
    merged: BookCandidate | None = Field(
        default=None,
        description="Best-of-all candidate (default provider preferred) with `field_sources`",
    )


class TextGroup(BaseModel):
    provider: str
    ok: bool
    error: str | None = None
    candidates: list[BookCandidate]


class TextLookup(BaseModel):
    results: list[TextGroup]


class CandidateImport(BaseModel):
    model_config = ConfigDict(extra="forbid")

    candidate: BookCandidate
    extra: BookUpdate | None = Field(
        default=None,
        description="Book fields that override / add to the candidate (tags, notes, ...)",
    )


class ProviderTestResult(BaseModel):
    ok: bool
    message: str


class ProviderAnswer(BaseModel):
    provider: str
    price: float | None = None
    currency: str | None = None
    availability: str | None = None
    url: str | None = None


class ProviderFailure(BaseModel):
    provider: str
    error: str


class LiveBlock(BaseModel):
    """The book's current live-price fields (see ``books.live_*``)."""

    model_config = ConfigDict(from_attributes=True)

    live_price: OutMoney | None
    live_currency: str | None
    live_availability: Availability | None
    live_source: str | None
    live_url: str | None
    live_checked_at: datetime | None


class LiveRefresh(BaseModel):
    """Result of a live-price refresh: the book's updated live block plus who answered."""

    live: LiveBlock
    answered: list[ProviderAnswer] = Field(description="Quotes recorded, best (live block) first")
    no_data: list[str] = Field(description="Providers that answered without price information")
    failed: list[ProviderFailure]
