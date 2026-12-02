"""Amazon Product Advertising API v5 (GetItems / SearchItems, AWS SigV4). Implemented from the
PA-API documentation and tested with fixtures: no credentials were available. NB: Amazon states
PA-API 5 is deprecated in favour of the Creators API (calls may be answered with HTTP 403)."""

import json
import re

import httpx

from booklib.providers.sigv4 import sign
from tests.providers.support import ISBN, FakeWeb

HOST = "webservices.amazon.de"
GET_ITEMS = f"https://{HOST}/paapi5/getitems"
SEARCH_ITEMS = f"https://{HOST}/paapi5/searchitems"
BARCODE = "/api/v1/lookup/barcode/"
ACCESS = "AKIAEXAMPLEACCESSKEY"
SECRET = "SECRETKEYSECRETKEYSECRETKEY0123456789ab"
CONFIG = {
    "access_key": ACCESS,
    "secret_key": SECRET,
    "partner_tag": "codex-21",
    "marketplace": "www.amazon.de",
}


async def enable(auth: httpx.AsyncClient) -> None:
    response = await auth.put("/api/v1/providers/amazon", json={"enabled": True, "config": CONFIG})
    assert response.status_code == 200, response.text


async def lookup(http: httpx.AsyncClient, code: str = ISBN) -> httpx.Response:
    return await http.get(f"{BARCODE}{code}", params={"provider": "amazon"})


async def test_requires_all_credentials_before_enabling(auth: httpx.AsyncClient) -> None:
    response = await auth.put(
        "/api/v1/providers/amazon",
        json={"enabled": True, "config": {"access_key": ACCESS, "secret_key": SECRET}},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "provider_not_configured"


async def test_getitems_request_is_signed_per_sigv4_for_the_marketplace_region(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(GET_ITEMS, method="POST", file="amazon_getitems_0140449132.json")
    await enable(auth)
    assert (await lookup(auth)).status_code == 200
    request = route.calls[0]
    body = json.loads(request.content)
    assert body["ItemIds"] == ["0140449132"]  # a book's ASIN is its ISBN-10
    assert body["PartnerTag"] == "codex-21"
    assert body["PartnerType"] == "Associates"
    assert body["Marketplace"] == "www.amazon.de"
    assert "Offers.Listings.Price" in body["Resources"]
    assert request.headers["x-amz-target"].endswith("ProductAdvertisingAPIv1.GetItems")
    assert request.headers["content-encoding"] == "amz-1.0"
    expected = sign(
        method="POST",
        host=HOST,
        path="/paapi5/getitems",
        query="",
        headers={
            "content-encoding": "amz-1.0",
            "x-amz-target": request.headers["x-amz-target"],
        },
        body=request.content,
        access_key=ACCESS,
        secret_key=SECRET,
        region="eu-west-1",
        service="ProductAdvertisingAPI",
        amz_date=request.headers["x-amz-date"],
    )
    assert request.headers["authorization"] == expected
    credential = (
        r"Credential=AKIAEXAMPLEACCESSKEY/\d{8}/eu-west-1/ProductAdvertisingAPI/aws4_request"
    )
    assert re.search(credential, expected)
    assert "SignedHeaders=content-encoding;host;x-amz-date;x-amz-target" in expected
    assert SECRET not in request.headers["authorization"]


async def test_getitems_item_is_normalised(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(GET_ITEMS, method="POST", file="amazon_getitems_0140449132.json")
    await enable(auth)
    candidate = (await lookup(auth)).json()["results"][0]["candidate"]
    assert candidate["provider"] == "amazon"
    assert candidate["title"] == "Crime and Punishment (Penguin Classics)"
    assert candidate["authors"] == ["Fyodor Dostoyevsky"]  # translator is not an author
    assert candidate["publisher"] == "Penguin Classics"
    assert candidate["published_date"] == "2003-02-27"
    assert candidate["page_count"] == 720
    assert candidate["language"] == "en"
    assert candidate["binding"] == "paperback"
    assert candidate["cover_url"].startswith("https://m.media-amazon.com/images/I/")
    assert candidate["list_price"] == "12.00"
    assert candidate["currency"] == "EUR"
    assert candidate["availability"] == "in_stock"
    assert candidate["barcode"] == ISBN
    assert candidate["provider_url"].startswith("https://www.amazon.de/dp/0140449132")


async def test_a_code_without_isbn10_is_searched_by_keyword(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    route = web.on(SEARCH_ITEMS, method="POST", file="amazon_searchitems_crime.json")
    await enable(auth)
    code = "9791234567896"  # 979 prefix: no ISBN-10 equivalent
    response = await lookup(auth, code)
    assert response.status_code == 200, response.text
    body = json.loads(route.calls[0].content)
    assert body["Keywords"] == code
    assert body["SearchIndex"] == "Books"
    assert response.json()["results"][0]["candidate"]["title"].startswith("Crime and Punishment")


async def test_no_results_404_is_a_clean_miss(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    web.on(GET_ITEMS, method="POST", file="amazon_no_results.json", status=404)
    await enable(auth)
    result = (await lookup(auth)).json()["results"][0]
    assert result["ok"] is True
    assert result["candidate"] is None


async def test_access_denied_is_explained_and_secrets_stay_hidden(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    web.on(GET_ITEMS, method="POST", file="amazon_access_denied.json", status=403)
    await enable(auth)
    response = await lookup(auth)
    result = response.json()["results"][0]
    assert result["ok"] is False
    assert "Creators API" in result["error"]
    assert "403" in result["error"]
    assert SECRET not in response.text
    assert ACCESS not in response.text


async def test_text_search_uses_searchitems(auth: httpx.AsyncClient, web: FakeWeb) -> None:
    route = web.on(SEARCH_ITEMS, method="POST", file="amazon_searchitems_crime.json")
    await enable(auth)
    response = await auth.get(
        "/api/v1/lookup/text",
        params={"title": "Crime and Punishment", "author": "Dostoevsky", "provider": "amazon"},
    )
    assert json.loads(route.calls[0].content)["Keywords"] == "Crime and Punishment Dostoevsky"
    assert len(response.json()["results"][0]["candidates"]) == 2


async def test_unsupported_marketplace_is_a_clear_error(
    auth: httpx.AsyncClient, web: FakeWeb
) -> None:
    config = {**CONFIG, "marketplace": "www.amazon.example"}
    await auth.put("/api/v1/providers/amazon", json={"enabled": True, "config": config})
    result = (await lookup(auth)).json()["results"][0]
    assert result["ok"] is False
    assert "marketplace" in result["error"].lower()
    assert web.requests == []
