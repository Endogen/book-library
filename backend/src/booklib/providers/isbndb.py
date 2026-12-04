"""ISBNdb (API key). ``GET /book/{isbn}`` with the key in the ``Authorization`` header; merchant
offers come with ``?with_prices=1``. The currency is the one the response names (``currency`` on
the offer or the book); ISBNdb documents USD but does not state it per response, so otherwise the
``currency`` setting applies (default USD, shown in Settings > Providers).
"""

import re
from decimal import Decimal
from typing import Any
from urllib.parse import quote

from booklib.currencies import iso_currency
from booklib.models.enums import Availability
from booklib.providers.abstract import HttpProvider
from booklib.providers.base import Capability, ConfigField, PriceQuote, ProviderConfig
from booklib.providers.dimensions import parse_labelled, parse_structured
from booklib.providers.http import ProviderError
from booklib.providers.normalise import make_candidate, money
from booklib.schemas.book import Dimensions
from booklib.schemas.candidate import BookCandidate

BASE = "https://api2.isbndb.com"
DEFAULT_CURRENCY = "USD"
_ROLE = re.compile(
    r"\((?:translator|illustrator|editor|foreword|introduction|afterword|narrator|contributor)",
    re.I,
)


def _authors(book: dict[str, Any]) -> list[str]:
    return [a for a in book.get("authors") or [] if isinstance(a, str) and not _ROLE.search(a)]


def _dimensions(book: dict[str, Any]) -> Dimensions | None:
    return parse_structured(book.get("dimensions_structured")) or parse_labelled(
        book.get("dimensions")
    )


def _currency(response: dict[str, Any], fallback: str) -> str:
    """What the response says (a listed ISO 4217 code), else the configured ``fallback``."""
    return iso_currency(response.get("currency")) or fallback


def _candidate(provider: str, book: dict[str, Any], fallback: str) -> BookCandidate | None:
    code = book.get("isbn13")
    return make_candidate(
        provider,
        title=book.get("title"),
        authors=_authors(book),
        barcode=code,
        isbn10=book.get("isbn"),
        publisher=book.get("publisher"),
        published_date=book.get("date_published"),
        page_count=book.get("pages"),
        language=book.get("language"),
        summary=book.get("synopsis") or book.get("overview"),
        categories=book.get("subjects"),
        binding=book.get("binding"),
        dimensions=_dimensions(book),
        cover_url=book.get("image"),
        list_price=book.get("msrp"),
        currency=_currency(book, fallback),
        provider_url=f"https://isbndb.com/book/{code}" if code else None,
    )


def _cheapest(offers: list[dict[str, Any]], condition: str) -> dict[str, Any] | None:
    priced = [
        (price, offer)
        for offer in offers
        if str(offer.get("condition", "")).casefold() == condition
        and (price := money(offer.get("price"))) is not None
    ]
    return min(priced, key=lambda item: item[0])[1] if priced else None


def _quote(provider: str, book: dict[str, Any], fallback: str) -> PriceQuote | None:
    offers = [o for o in book.get("prices") or [] if isinstance(o, dict)]
    for condition, availability in (
        ("new", Availability.in_stock),
        ("used", Availability.used_only),
    ):
        offer = _cheapest(offers, condition)
        if offer:
            price: Decimal | None = money(offer.get("price"))
            return PriceQuote(
                price=price,
                currency=iso_currency(offer.get("currency")) or _currency(book, fallback),
                availability=availability,
                source=provider,
                url=offer.get("link"),
            )
    return None


class IsbndbProvider(HttpProvider):
    key = "isbndb"
    name = "ISBNdb"
    default_priority = 50
    capabilities = frozenset(
        {Capability.metadata, Capability.cover, Capability.price, Capability.search_by_text}
    )
    config_schema = (
        ConfigField("api_key", "API key", secret=True, required=True),
        ConfigField(
            "currency",
            f"Price currency when ISBNdb names none, ISO 4217 (default {DEFAULT_CURRENCY})",
        ),
    )
    min_interval_s = 1.0  # the entry plan allows 1 request per second

    def _fallback_currency(self, config: ProviderConfig) -> str:
        configured = config.get("currency")
        if not configured:
            return DEFAULT_CURRENCY
        if (code := iso_currency(configured)) is None:
            raise ProviderError(
                f"The ISBNdb currency setting {str(configured)!r} is not an ISO 4217 code "
                "(for example USD or EUR)"
            )
        return code

    def _headers(self, config: ProviderConfig) -> dict[str, str]:
        return {"Authorization": str(config["api_key"]), "Accept": "application/json"}

    async def _book(self, code: str, config: ProviderConfig, **extra: Any) -> dict[str, Any] | None:
        data = await self.get_json(
            f"{BASE}/book/{code}", config, headers=self._headers(config), allow_404=True, **extra
        )
        return (data or {}).get("book")

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        book = await self._book(code, config)
        return _candidate(self.key, book, self._fallback_currency(config)) if book else None

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        book = await self._book(code, config, params={"with_prices": 1}, cache=False)
        return _quote(self.key, book, self._fallback_currency(config)) if book else None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        # A "title" column would hide the author, so with one the query searches every column.
        # NOT verified against ISBNdb's official reference: isbndb.com answers automated fetches
        # with 403 and no API key was at hand. What third-party sources and the FAQ summary say:
        # `column` is optional (default: every column; title, author, date_published, subjects
        # narrow it), `page`/`pageSize` paginate, and the query text is the path segment. The
        # request shape is pinned in tests/providers/test_isbndb.py; if the live API disagrees,
        # change both. `language` and `shouldMatchAll` exist but are deliberately not sent.
        params: dict[str, str | int] = {"page": 1, "pageSize": 20}
        if not author:
            params["column"] = "title"
        query = f"{title} {author}" if author else title
        data = await self.get_json(
            f"{BASE}/books/{quote(query, safe='')}",
            config,
            headers=self._headers(config),
            params=params,
        )
        books = (data or {}).get("books") or []
        fallback = self._fallback_currency(config)
        return [c for b in books if (c := _candidate(self.key, b, fallback))]
