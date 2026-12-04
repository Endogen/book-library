"""Google Books (``volumes`` API). Keyless works but the shared quota is often exhausted; an API
key (optional) is sent as ``key``. ``saleInfo`` provides price and availability.
"""

from typing import Any

from booklib.models.enums import Availability
from booklib.providers.abstract import HttpProvider
from booklib.providers.base import Capability, ConfigField, PriceQuote, ProviderConfig
from booklib.providers.dimensions import build_dimensions
from booklib.providers.normalise import make_candidate, money
from booklib.schemas.book import Dimensions
from booklib.schemas.candidate import BookCandidate

URL = "https://www.googleapis.com/books/v1/volumes"
_SIZE_KEYS = ("height", "width", "thickness")
_SALEABILITY = {
    "FOR_SALE": Availability.in_stock,
    "FREE": Availability.in_stock,
    "FOR_PREORDER": Availability.preorder,
}


def _identifier(info: dict[str, Any], kind: str) -> str | None:
    for item in info.get("industryIdentifiers") or []:
        if item.get("type") == kind:
            return item.get("identifier")
    return None


def _cover(info: dict[str, Any]) -> str | None:
    links = info.get("imageLinks") or {}
    url = links.get("thumbnail") or links.get("smallThumbnail")
    if not url:
        return None
    return url.replace("http://", "https://", 1).replace("&edge=curl", "")


def _dimensions(info: dict[str, Any]) -> Dimensions | None:
    return build_dimensions(**{k: (info.get("dimensions") or {}).get(k) for k in _SIZE_KEYS})


def _candidate(provider: str, volume: dict[str, Any]) -> BookCandidate | None:
    info = volume.get("volumeInfo") or {}
    return make_candidate(
        provider,
        title=info.get("title"),
        subtitle=info.get("subtitle"),
        authors=info.get("authors"),
        barcode=_identifier(info, "ISBN_13"),
        isbn10=_identifier(info, "ISBN_10"),
        publisher=info.get("publisher"),
        published_date=info.get("publishedDate"),
        language=info.get("language"),
        page_count=info.get("pageCount"),
        summary=info.get("description"),
        categories=info.get("categories"),
        dimensions=_dimensions(info),
        cover_url=_cover(info),
        provider_url=info.get("canonicalVolumeLink") or info.get("infoLink"),
    )


def _quote(provider: str, volume: dict[str, Any]) -> PriceQuote | None:
    sale = volume.get("saleInfo") or {}
    availability = _SALEABILITY.get(sale.get("saleability", ""))
    if availability is None:  # NOT_FOR_SALE says nothing about the print edition's market
        return None
    retail = sale.get("retailPrice") or sale.get("listPrice") or {}
    return PriceQuote(
        price=money(retail.get("amount")),
        currency=retail.get("currencyCode"),
        availability=availability,
        source=provider,
        url=sale.get("buyLink"),
    )


class GoogleBooksProvider(HttpProvider):
    key = "googlebooks"
    name = "Google Books"
    default_priority = 20
    capabilities = frozenset(
        {Capability.metadata, Capability.cover, Capability.price, Capability.search_by_text}
    )
    config_schema = (
        ConfigField("api_key", "API key (optional, raises the quota)", secret=True),
        ConfigField("country", "Country code for prices, e.g. DE (optional)"),
    )
    min_interval_s = 0.2

    def _params(self, config: ProviderConfig, query: str, **extra: Any) -> dict[str, Any]:
        params: dict[str, Any] = {"q": query, "printType": "books", **extra}
        if config.get("api_key"):
            params["key"] = config["api_key"]
        if config.get("country"):
            params["country"] = config["country"]
        return params

    async def _volumes(
        self, config: ProviderConfig, query: str, *, cache: bool = True, **extra: Any
    ) -> list[dict[str, Any]]:
        params = self._params(config, query, **extra)
        data = await self.get_json(URL, config, params=params, cache=cache)
        return (data or {}).get("items") or []

    async def _volume_for(self, code: str, config: ProviderConfig, cache: bool) -> dict | None:
        volumes = await self._volumes(config, f"isbn:{code}", cache=cache, maxResults=5)
        exact = [v for v in volumes if _identifier(v.get("volumeInfo") or {}, "ISBN_13") == code]
        matches = exact or volumes
        return matches[0] if matches else None

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        volume = await self._volume_for(code, config, cache=True)
        return _candidate(self.key, volume) if volume else None

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        volume = await self._volume_for(code, config, cache=False)
        return _quote(self.key, volume) if volume else None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        query = f'intitle:"{_plain(title)}"'
        if author:
            query += f' inauthor:"{_plain(author)}"'
        volumes = await self._volumes(config, query, maxResults=10)
        return [c for v in volumes if (c := _candidate(self.key, v))]


def _plain(text: str) -> str:
    return text.replace('"', " ").strip()
