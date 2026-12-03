"""Amazon Product Advertising API v5 (``GetItems`` / ``SearchItems``) with our own AWS SigV4.

Books are addressed by ASIN, which for books is the ISBN-10; codes without an ISBN-10 (979...)
are found with ``SearchItems`` by keyword. Metadata comes from ``ItemInfo``, the cover from
``Images``, price/availability from ``Offers`` (list price = ``SavingBasis``).

NOTE: Amazon announced PA-API 5 is deprecated in favour of the Creators API and may already
answer HTTP 403 ``AccessDeniedException``; that message is surfaced to the user as is.
"""

import json
from datetime import UTC, datetime
from typing import Any

from booklib.models.enums import Availability
from booklib.providers import sigv4
from booklib.providers.abstract import HttpProvider
from booklib.providers.base import Capability, ConfigField, PriceQuote, ProviderConfig
from booklib.providers.http import ProviderError
from booklib.providers.normalise import make_candidate, money
from booklib.schemas.candidate import BookCandidate
from booklib.services import isbn

SERVICE = "ProductAdvertisingAPI"
TARGET = "com.amazon.paapi5.v1.ProductAdvertisingAPIv1."
DEFAULT_MARKETPLACE = "www.amazon.com"
# marketplace -> SigV4 region (host is webservices.<marketplace without 'www.'>)
_REGIONS = {
    **dict.fromkeys(["com", "ca", "com.mx", "com.br"], "us-east-1"),
    **dict.fromkeys(
        ["co.uk", "de", "fr", "it", "es", "nl", "se", "pl", "in", "ae", "sa", "com.tr", "com.be"],
        "eu-west-1",
    ),
    **dict.fromkeys(["co.jp", "com.au", "sg"], "us-west-2"),
}
_OFFER_RESOURCES = [
    "Offers.Listings.Price",
    "Offers.Listings.SavingBasis",
    "Offers.Listings.Availability.Type",
    "Offers.Listings.Availability.Message",
]
_ITEM_RESOURCES = [
    "Images.Primary.Large",
    "ItemInfo.Title",
    "ItemInfo.ByLineInfo",
    "ItemInfo.ContentInfo",
    "ItemInfo.Classifications",
    "ItemInfo.ManufactureInfo",
    *_OFFER_RESOURCES,
]
_AVAILABILITY = {
    "now": Availability.in_stock,
    "preorder": Availability.preorder,
    "backorder": Availability.out_of_stock,
}
_AUTHOR_ROLES = {"author", "autor", "autore", "auteur", "autora"}


def _value(node: Any, *path: str) -> Any:
    for key in path:
        node = node.get(key) if isinstance(node, dict) else None
    return node


def _authors(item: dict[str, Any]) -> list[str]:
    people = _value(item, "ItemInfo", "ByLineInfo", "Contributors") or []
    authors = [
        p["Name"]
        for p in people
        if p.get("Name")
        and (p.get("RoleType") == "author" or str(p.get("Role", "")).casefold() in _AUTHOR_ROLES)
    ]
    return authors or [p["Name"] for p in people[:1] if p.get("Name")]


def _listing(item: dict[str, Any]) -> dict[str, Any]:
    listings = _value(item, "Offers", "Listings") or []
    return listings[0] if listings else {}


def _availability(listing: dict[str, Any]) -> Availability | None:
    kind = _value(listing, "Availability", "Type")
    return _AVAILABILITY.get(str(kind).casefold(), Availability.unknown) if kind else None


def _candidate(provider: str, item: dict[str, Any], code: str | None) -> BookCandidate | None:
    info = item.get("ItemInfo") or {}
    listing = _listing(item)
    languages = _value(info, "ContentInfo", "Languages", "DisplayValues") or [{}]
    return make_candidate(
        provider,
        title=_value(info, "Title", "DisplayValue"),
        authors=_authors(item),
        barcode=code or item.get("ASIN"),
        publisher=_value(info, "ByLineInfo", "Manufacturer", "DisplayValue"),
        published_date=_value(info, "ContentInfo", "PublicationDate", "DisplayValue"),
        page_count=_value(info, "ContentInfo", "PagesCount", "DisplayValue"),
        language=languages[0].get("DisplayValue"),
        binding=_value(info, "Classifications", "Binding", "DisplayValue"),
        cover_url=_value(item, "Images", "Primary", "Large", "URL"),
        provider_url=item.get("DetailPageURL"),
        list_price=_value(listing, "SavingBasis", "Amount"),
        currency=_value(listing, "SavingBasis", "Currency"),
        availability=_availability(listing),
    )


def _quote(provider: str, item: dict[str, Any]) -> PriceQuote | None:
    listing = _listing(item)
    if not listing:
        return None
    return PriceQuote(
        price=money(_value(listing, "Price", "Amount")),
        currency=_value(listing, "Price", "Currency"),
        availability=_availability(listing) or Availability.unknown,
        source=provider,
        url=item.get("DetailPageURL"),
    )


class AmazonProvider(HttpProvider):
    key = "amazon"
    name = "Amazon"
    default_priority = 60
    capabilities = frozenset(
        {Capability.metadata, Capability.cover, Capability.price, Capability.search_by_text}
    )
    config_schema = (
        ConfigField("access_key", "Access key", secret=True, required=True),
        ConfigField("secret_key", "Secret key", secret=True, required=True),
        ConfigField("partner_tag", "Partner (associate) tag", required=True),
        ConfigField(
            "marketplace", f"Marketplace, e.g. www.amazon.de (default {DEFAULT_MARKETPLACE})"
        ),
    )
    min_interval_s = 1.0  # PA-API starts at 1 request per second

    def _endpoint(self, config: ProviderConfig) -> tuple[str, str, str]:
        marketplace = str(config.get("marketplace") or DEFAULT_MARKETPLACE).strip().lower()
        region = _REGIONS.get(marketplace.removeprefix("www.amazon."))
        if not marketplace.startswith("www.amazon.") or region is None:
            raise ProviderError(f"Unsupported Amazon marketplace '{marketplace[:60]}'")
        return marketplace, f"webservices.{marketplace.removeprefix('www.')}", region

    async def _call(
        self, operation: str, payload: dict[str, Any], config: ProviderConfig
    ) -> dict[str, Any] | None:
        marketplace, host, region = self._endpoint(config)
        path = f"/paapi5/{operation.lower()}"
        body = json.dumps(
            {
                **payload,
                "PartnerTag": config["partner_tag"],
                "PartnerType": "Associates",
                "Marketplace": marketplace,
            },
            separators=(",", ":"),
        ).encode()
        signed = {"content-encoding": "amz-1.0", "x-amz-target": TARGET + operation}
        amz_date = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
        authorization = sigv4.sign(
            method="POST",
            host=host,
            path=path,
            query="",
            headers=signed,
            body=body,
            access_key=str(config["access_key"]),
            secret_key=str(config["secret_key"]),
            region=region,
            service=SERVICE,
            amz_date=amz_date,
        )
        headers = {
            **signed,
            "content-type": "application/json; charset=utf-8",
            "x-amz-date": amz_date,
            "authorization": authorization,
        }
        raw = await self.http.request(
            "POST",
            f"https://{host}{path}",
            content=body,
            headers=headers,
            **self.options(config, cache=False, allow_404=True),
        )
        return raw.json() if raw else None

    async def _item(self, code: str, config: ProviderConfig, resources: list[str]) -> dict | None:
        isbn10 = isbn.isbn13_to_isbn10(code)
        if isbn10:
            data = await self._call(
                "GetItems", {"ItemIds": [isbn10], "Resources": resources}, config
            )
            items = _value(data, "ItemsResult", "Items")
        else:
            payload = {"Keywords": code, "SearchIndex": "Books", "ItemCount": 1}
            data = await self._call("SearchItems", {**payload, "Resources": resources}, config)
            items = _value(data, "SearchResult", "Items")
        return items[0] if items else None

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        item = await self._item(code, config, _ITEM_RESOURCES)
        return _candidate(self.key, item, code) if item else None

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        item = await self._item(code, config, _OFFER_RESOURCES)
        return _quote(self.key, item) if item else None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        payload = {
            "Keywords": f"{title} {author}" if author else title,
            "SearchIndex": "Books",
            "ItemCount": 10,
            "Resources": _ITEM_RESOURCES,
        }
        data = await self._call("SearchItems", payload, config)
        items = _value(data, "SearchResult", "Items") or []
        return [c for item in items if (c := _candidate(self.key, item, None))]
