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

from booklib.models.enums import Availability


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
    """Book metadata returned by a provider (subset of book fields + provenance)."""

    model_config = ConfigDict(extra="allow")

    title: str
    provider: str
    authors: list[str] = []
    cover_url: str | None = None
    provider_url: str | None = None
    confidence: float = Field(default=1.0, ge=0, le=1)


class PriceQuote(BaseModel):
    price: Decimal | None
    currency: str | None
    availability: Availability = Availability.unknown
    source: str
    url: str | None = None
    checked_at: datetime | None = None


ProviderConfig = Mapping[str, Any]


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
