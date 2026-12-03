"""The book metadata a provider returns (``BookCandidate``), the contract between providers,
the lookup/merge services, the REST schemas and MCP."""

from decimal import Decimal

from pydantic import BaseModel, ConfigDict, Field

from booklib.models.enums import Availability, Binding
from booklib.schemas.book import Dimensions


class BookCandidate(BaseModel):
    """Book metadata returned by a provider (subset of book fields + provenance).

    ``field_sources`` is only filled by ``services.lookup.merge_candidates``: it names, per field,
    the provider the value was taken from.
    """

    model_config = ConfigDict(extra="allow")

    title: str
    provider: str
    subtitle: str | None = None
    authors: list[str] = []
    barcode: str | None = None
    isbn10: str | None = None
    publisher: str | None = None
    published_date: str | None = None
    language: str | None = None
    page_count: int | None = None
    summary: str | None = None
    categories: list[str] = []
    binding: Binding | None = None
    dimensions: Dimensions | None = None
    cover_url: str | None = None
    provider_url: str | None = None
    list_price: Decimal | None = None
    currency: str | None = None
    availability: Availability | None = None
    community_rating: float | None = Field(default=None, ge=0, le=5)
    community_ratings_count: int | None = None
    confidence: float = Field(default=1.0, ge=0, le=1)
    field_sources: dict[str, str] = {}
