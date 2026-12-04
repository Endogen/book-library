"""Provider contract.

Real providers (openlibrary, googlebooks, ...) live in sibling modules and are listed in
``providers.builtin``. This module only defines the surface the settings API and the lookup
layer rely on.
"""

from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from enum import StrEnum
from typing import Any, Protocol, runtime_checkable

from pydantic import BaseModel

from booklib.models.enums import Availability
from booklib.schemas.candidate import BookCandidate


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
    # Read-only members: the built-in providers declare them as class variables.
    @property
    def key(self) -> str: ...

    @property
    def name(self) -> str: ...

    @property
    def default_priority(self) -> int: ...

    @property
    def capabilities(self) -> frozenset[Capability]: ...

    @property
    def config_schema(self) -> Sequence[ConfigField]: ...

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None: ...

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]: ...

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None: ...
