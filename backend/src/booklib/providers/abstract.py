"""Base class for HTTP-backed providers: shared plumbing, safe defaults for optional abilities."""

from typing import Any, ClassVar

from booklib.providers.base import (
    BookCandidate,
    Capability,
    ConfigField,
    PriceQuote,
    ProviderConfig,
)
from booklib.providers.http import ProviderHttp


class HttpProvider:
    """Subclasses set the class attributes and implement what their capabilities promise."""

    key: ClassVar[str]
    name: ClassVar[str]
    default_priority: ClassVar[int]
    capabilities: ClassVar[frozenset[Capability]]
    config_schema: ClassVar[tuple[ConfigField, ...]] = ()
    min_interval_s: ClassVar[float] = 0.0  # politeness: minimum gap between our requests

    def __init__(self, http: ProviderHttp) -> None:
        self.http = http

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        raise NotImplementedError

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        return []

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        return None

    # --- helpers for subclasses -------------------------------------------------------------

    def secrets(self, config: ProviderConfig) -> list[str]:
        return [
            str(config[f.field]) for f in self.config_schema if f.secret and config.get(f.field)
        ]

    def options(self, config: ProviderConfig, **extra: Any) -> dict[str, Any]:
        """Keyword options shared by every ProviderHttp call of this provider."""
        return {
            "limiter": self.key,
            "interval": self.min_interval_s,
            "secrets": self.secrets(config),
            **extra,
        }

    async def get_json(self, url: str, config: ProviderConfig, **extra: Any) -> Any:
        return await self.http.get_json(url, **self.options(config, **extra))

    async def get_text(self, url: str, config: ProviderConfig, **extra: Any) -> str | None:
        return await self.http.get_text(url, **self.options(config, **extra))

    async def post_json(self, url: str, config: ProviderConfig, **extra: Any) -> Any:
        return await self.http.post_json(url, **self.options(config, **extra))
