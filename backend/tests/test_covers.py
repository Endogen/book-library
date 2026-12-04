"""Covers: upload, spine colour derivation, cover-from-url with SSRF guard."""

import asyncio
import socket
from collections.abc import AsyncIterator, Callable

import httpx
import pytest
from fastapi import FastAPI

from booklib.services.remote_fetch import RemoteFetcher, system_resolver
from tests.helpers import create_book, png_bytes

PUBLIC_IP = "93.184.216.34"
RED = (200, 30, 30)
BLUE = (30, 40, 200)


def channels(hex_color: str) -> tuple[int, int, int]:
    return int(hex_color[1:3], 16), int(hex_color[3:5], 16), int(hex_color[5:7], 16)


async def upload_cover(
    http: httpx.AsyncClient, book_id: str, data: bytes, name: str = "c.png"
) -> httpx.Response:
    return await http.post(f"/api/v1/books/{book_id}/cover", files={"file": (name, data)})


async def test_cover_upload_requires_login(client: httpx.AsyncClient) -> None:
    response = await upload_cover(client, "00000000-0000-0000-0000-000000000000", png_bytes())
    assert response.status_code == 401


async def test_cover_upload_sets_cover_and_derives_spine_color(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Red book")
    assert book["cover_image_id"] is None
    assert book["spine_color"] is None
    response = await upload_cover(auth, book["id"], png_bytes(RED))
    assert response.status_code == 200
    updated = response.json()
    assert updated["cover_image_id"]
    red, green, blue = channels(updated["spine_color"])
    assert red > 150 and green < 80 and blue < 80
    image = await auth.get(f"/api/v1/images/{updated['cover_image_id']}")
    assert image.status_code == 200


async def test_spine_color_follows_cover_until_set_by_hand(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="Changing")
    first = (await upload_cover(auth, book["id"], png_bytes(RED))).json()
    second = (await upload_cover(auth, book["id"], png_bytes(BLUE))).json()
    assert channels(second["spine_color"])[2] > 150  # blue now
    assert second["cover_image_id"] != first["cover_image_id"]

    await auth.patch(f"/api/v1/books/{book['id']}", json={"spine_color": "#123456"})
    third = (await upload_cover(auth, book["id"], png_bytes(RED))).json()
    assert third["spine_color"] == "#123456"  # manual colour is never overwritten


async def test_explicit_spine_color_on_create_wins_over_cover(auth: httpx.AsyncClient) -> None:
    image = await auth.post("/api/v1/images", files={"file": ("c.png", png_bytes(RED))})
    book = await create_book(
        auth, title="x", cover_image_id=image.json()["id"], spine_color="#00ff00"
    )
    assert book["spine_color"] == "#00ff00"


async def test_cover_image_id_on_create_derives_color_and_clearing_resets_it(
    auth: httpx.AsyncClient,
) -> None:
    image = await auth.post("/api/v1/images", files={"file": ("c.png", png_bytes(BLUE))})
    book = await create_book(auth, title="x", cover_image_id=image.json()["id"])
    assert channels(book["spine_color"])[2] > 150
    cleared = await auth.patch(f"/api/v1/books/{book['id']}", json={"cover_image_id": None})
    assert cleared.json()["cover_image_id"] is None
    assert cleared.json()["spine_color"] is None


async def test_cover_upload_rejects_non_images_and_unknown_books(auth: httpx.AsyncClient) -> None:
    book = await create_book(auth, title="x")
    bad = await upload_cover(auth, book["id"], b"not an image")
    assert bad.status_code == 422
    assert bad.json()["error"]["code"] == "unsupported_image"
    missing = await upload_cover(auth, "00000000-0000-0000-0000-000000000000", png_bytes())
    assert missing.status_code == 404
    assert missing.json()["error"]["code"] == "book_not_found"


# ----------------------------------------------------------- cover-from-url


def install_fetcher(
    app: FastAPI,
    handler: Callable[[httpx.Request], httpx.Response],
    resolved: list[str] | None = None,
) -> list[httpx.Request]:
    """Replace the app's fetcher with one that resolves to ``resolved`` and uses ``handler``."""
    seen: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return handler(request)

    async def resolver(host: str) -> list[str]:
        return resolved if resolved is not None else [PUBLIC_IP]

    app.state.remote_fetcher = RemoteFetcher(
        resolver=resolver, transport=httpx.MockTransport(record)
    )
    return seen


def image_response(_: httpx.Request) -> httpx.Response:
    return httpx.Response(200, content=png_bytes(RED), headers={"content-type": "image/png"})


async def post_url(http: httpx.AsyncClient, book_id: str, url: str) -> httpx.Response:
    return await http.post(f"/api/v1/books/{book_id}/cover-from-url", json={"url": url})


async def test_cover_from_url_downloads_and_pins_connection_to_validated_ip(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    seen = install_fetcher(app, image_response)
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "https://covers.example.org/a/b.png?size=l")
    assert response.status_code == 200
    assert response.json()["cover_image_id"]
    assert channels(response.json()["spine_color"])[0] > 150
    request = seen[0]
    assert request.url.host == PUBLIC_IP  # connection pinned to the resolved, validated address
    assert request.headers["host"] == "covers.example.org"
    assert request.url.path == "/a/b.png"
    assert request.url.query == b"size=l"
    assert request.extensions["sni_hostname"] == "covers.example.org"


@pytest.mark.parametrize(
    "url",
    [
        "http://127.0.0.1/x.png",
        "http://localhost/x.png",
        "http://169.254.169.254/latest/meta-data",
        "http://10.0.0.5/x.png",
        "http://192.168.1.10:8080/x.png",
        "http://172.16.0.1/x.png",
        "http://[::1]/x.png",
        "http://0.0.0.0/x.png",
        "http://100.64.0.1/x.png",
        "ftp://example.org/x.png",
        "file:///etc/passwd",
        "gopher://example.org/",
        "http:///nohost",
    ],
)
async def test_cover_from_url_blocks_internal_targets(auth: httpx.AsyncClient, url: str) -> None:
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], url)
    assert response.status_code == 422, url
    assert response.json()["error"]["code"] == "url_not_allowed"


async def test_cover_from_url_blocks_hosts_resolving_to_private_addresses(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    seen = install_fetcher(app, image_response, resolved=["10.1.2.3"])
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://rebind.example.org/x.png")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "url_not_allowed"
    assert seen == []  # nothing was requested

    install_fetcher(app, image_response, resolved=[PUBLIC_IP, "127.0.0.1"])
    mixed = await post_url(auth, book["id"], "http://mixed.example.org/x.png")
    assert mixed.status_code == 422


async def test_cover_from_url_revalidates_every_redirect(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(302, headers={"location": "http://169.254.169.254/secret"})

    seen = install_fetcher(app, handler)
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://good.example.org/x.png")
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "url_not_allowed"
    assert len(seen) == 1  # the metadata address was never contacted


async def test_cover_from_url_follows_public_redirects(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/start":
            return httpx.Response(301, headers={"location": "/final.png"})
        return image_response(request)

    install_fetcher(app, handler)
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://good.example.org/start")
    assert response.status_code == 200


async def test_cover_from_url_stops_redirect_loops(app: FastAPI, auth: httpx.AsyncClient) -> None:
    install_fetcher(app, lambda r: httpx.Response(302, headers={"location": "/again"}))
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://good.example.org/start")
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "fetch_failed"


async def test_cover_from_url_reports_upstream_errors_and_bad_content(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    book = await create_book(auth, title="x")
    install_fetcher(app, lambda r: httpx.Response(404))
    missing = await post_url(auth, book["id"], "http://good.example.org/x.png")
    assert missing.status_code == 502
    assert missing.json()["error"]["code"] == "fetch_failed"

    install_fetcher(app, lambda r: httpx.Response(200, content=b"<html>not an image</html>"))
    html = await post_url(auth, book["id"], "http://good.example.org/x.png")
    assert html.status_code == 422
    assert html.json()["error"]["code"] == "unsupported_image"


class BrokenBody(httpx.AsyncByteStream):
    def __init__(self, error: httpx.HTTPError) -> None:
        self.error = error

    async def __aiter__(self) -> AsyncIterator[bytes]:
        yield b"partial"
        raise self.error


@pytest.mark.parametrize(
    "error",
    [httpx.ReadTimeout("read timed out"), httpx.RemoteProtocolError("peer closed connection")],
)
async def test_a_body_that_breaks_off_is_an_upstream_error(
    app: FastAPI, auth: httpx.AsyncClient, error: httpx.HTTPError
) -> None:
    install_fetcher(app, lambda r: httpx.Response(200, stream=BrokenBody(error)))
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://good.example.org/x.png")
    assert response.status_code == 502
    assert response.json()["error"]["code"] == "fetch_failed"


async def test_an_unreachable_address_falls_back_to_the_next_validated_one(
    app: FastAPI, auth: httpx.AsyncClient
) -> None:
    ipv6 = "2600:9000:2000::1"

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.host == ipv6:
            raise httpx.ConnectError("network is unreachable", request=request)
        return image_response(request)

    seen = install_fetcher(app, handler, resolved=[ipv6, PUBLIC_IP])
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://dual.example.org/x.png")
    assert response.status_code == 200, response.text
    assert [r.url.host for r in seen] == [ipv6, PUBLIC_IP]


async def test_system_resolver_keeps_the_getaddrinfo_order(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """No sorting: as strings an IPv6 address would sort before IPv4 ("2600..." < "99...")."""
    infos = [
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("99.84.10.1", 0)),
        (socket.AF_INET6, socket.SOCK_STREAM, 6, "", ("2600:9000:2000::1", 0, 0, 0)),
        (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("99.84.10.1", 0)),
    ]

    async def fake_getaddrinfo(*args: object, **kwargs: object) -> list:
        return infos

    monkeypatch.setattr(asyncio.get_running_loop(), "getaddrinfo", fake_getaddrinfo)
    assert await system_resolver("cdn.example") == ["99.84.10.1", "2600:9000:2000::1"]


async def test_cover_from_url_respects_size_limit(app: FastAPI, auth: httpx.AsyncClient) -> None:
    limit = app.state.settings.max_upload_bytes
    install_fetcher(app, lambda r: httpx.Response(200, headers={"content-length": str(limit + 1)}))
    book = await create_book(auth, title="x")
    response = await post_url(auth, book["id"], "http://good.example.org/huge.png")
    assert response.status_code == 413


async def test_cover_from_url_requires_login_and_valid_body(
    anonymous: httpx.AsyncClient, auth: httpx.AsyncClient
) -> None:
    book = await create_book(auth, title="x")
    assert (await post_url(anonymous, book["id"], "http://a.example.org/x.png")).status_code == 401
    empty = await auth.post(f"/api/v1/books/{book['id']}/cover-from-url", json={})
    assert empty.status_code == 422
