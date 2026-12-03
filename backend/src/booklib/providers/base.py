"""Provider contract.

Real providers (openlibrary, googlebooks, ...) live in sibling modules and call
``booklib.providers.registry.register(...)``. This package only defines the plug-in surface
the settings API and the lookup layer rely on.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any, Protocol, runtime_checkable

from pydantic import BaseModel, ConfigDict, Field

from booklib.models.enums import Availability, Binding
from booklib.schemas.book import Dimensions


class Capability(StrEnum):
    metadata = "metadata"
    cover = "cover"
    price = "price"
    search_by_text = "search_by_text"


@dataclass(frozen=True)
class ConfigField:
    field: str
    label: str
    secret: bool = False
    required: bool = False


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


class PriceQuote(BaseModel):
    price: Decimal | None
    currency: str | None
    availability: Availability = Availability.unknown
    source: str
    url: str | None = None
    checked_at: datetime | None = None


ProviderConfig = Mapping[str, Any]


def secret_values(schema: Sequence[ConfigField], config: ProviderConfig) -> list[str]:
    """The configured values of secret fields (for redacting them from messages)."""
    return [str(config[f.field]) for f in schema if f.secret and config.get(f.field)]


@runtime_checkable
class Provider(Protocol):
    key: str
    name: str
    default_priority: int
    capabilities: frozenset[Capability]
    config_schema: Sequence[ConfigField]

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None: ...

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]: ...

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None: ...
