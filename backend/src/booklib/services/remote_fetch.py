"""SSRF-safe download of remote resources (cover images, provider assets).

Every hop (including redirects) is validated: http(s) only, and *all* addresses the host
resolves to must be globally routable (no loopback / private / link-local / reserved).
The connection is pinned to a validated IP so a DNS rebind cannot swap it afterwards; the
addresses are tried in resolver order (a dual-stack host still works without an IPv6 route).
"""

import asyncio
import ipaddress
import socket
from collections.abc import Awaitable, Callable
from urllib.parse import urljoin, urlsplit

import httpx

from booklib.errors import PayloadTooLarge, UpstreamError, ValidationFailed

Resolver = Callable[[str], Awaitable[list[str]]]
MAX_REDIRECTS = 3
USER_AGENT = "Codex-Library/1.0 (+personal book library)"


async def system_resolver(host: str) -> list[str]:
    loop = asyncio.get_running_loop()
    try:
        infos = await loop.getaddrinfo(host, None, type=socket.SOCK_STREAM)
    except socket.gaierror as error:
        raise UpstreamError(f"Could not resolve host '{host}'", code="fetch_failed") from error
    addresses = (info[4][0] for info in infos)
    return list(dict.fromkeys(a for a in addresses if isinstance(a, str)))  # de-duplicated, ordered


def _blocked(url: str) -> ValidationFailed:
    return ValidationFailed(
        f"URL '{url}' is not allowed: only public http(s) hosts can be fetched",
        code="url_not_allowed",
    )


def _fetch_failed(url: str, error: httpx.HTTPError) -> UpstreamError:
    return UpstreamError(f"Could not fetch '{url}': {error}", code="fetch_failed")


def _is_public(address: str) -> bool:
    return ipaddress.ip_address(address.split("%")[0]).is_global


class RemoteFetcher:
    def __init__(
        self,
        *,
        resolver: Resolver = system_resolver,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout_s: float = 10.0,
    ) -> None:
        self._resolver = resolver
        self._transport = transport
        self._timeout = timeout_s

    async def _validated_addresses(self, url: str) -> tuple[httpx.URL, list[str]]:
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise _blocked(url)
        host = parts.hostname
        try:
            addresses = [str(ipaddress.ip_address(host))]  # literal IP in the URL
        except ValueError:
            addresses = await self._resolver(host)
        if not addresses or not all(_is_public(address) for address in addresses):
            raise _blocked(url)
        return httpx.URL(url), addresses

    @staticmethod
    def _pinned_request(url: httpx.URL, address: str) -> httpx.Request:
        """Connect to the validated IP; keep Host header and TLS SNI/verification on the name."""
        return httpx.Request(
            "GET",
            url.copy_with(host=address),
            headers={"Host": url.netloc.decode(), "User-Agent": USER_AGENT, "Accept": "*/*"},
            extensions={"sni_hostname": url.host},
        )

    async def _read_limited(self, response: httpx.Response, max_bytes: int) -> bytes:
        declared = response.headers.get("content-length")
        if declared and declared.isdigit() and int(declared) > max_bytes:
            raise PayloadTooLarge("Remote file is larger than the upload limit")
        chunks: list[bytes] = []
        total = 0
        async for chunk in response.aiter_bytes():
            total += len(chunk)
            if total > max_bytes:
                raise PayloadTooLarge("Remote file is larger than the upload limit")
            chunks.append(chunk)
        return b"".join(chunks)

    async def fetch(self, url: str, *, max_bytes: int) -> bytes:
        async with httpx.AsyncClient(
            transport=self._transport, timeout=self._timeout, follow_redirects=False
        ) as client:
            for _ in range(MAX_REDIRECTS + 1):
                parsed, addresses = await self._validated_addresses(url)
                response = await self._send(client, parsed, addresses, url)
                if response.has_redirect_location:
                    url = urljoin(url, response.headers["location"])
                    await response.aclose()
                    continue
                try:
                    return await self._body(response, max_bytes, url)
                finally:
                    await response.aclose()
        raise UpstreamError("Too many redirects", code="fetch_failed")

    async def _send(
        self, client: httpx.AsyncClient, url: httpx.URL, addresses: list[str], raw_url: str
    ) -> httpx.Response:
        """Try each validated address in turn; only a failed connection moves to the next one."""
        for address in addresses[:-1]:
            try:
                return await client.send(self._pinned_request(url, address), stream=True)
            except (httpx.ConnectError, httpx.ConnectTimeout):
                continue
        try:
            return await client.send(self._pinned_request(url, addresses[-1]), stream=True)
        except httpx.HTTPError as error:
            raise _fetch_failed(raw_url, error) from error

    async def _body(self, response: httpx.Response, max_bytes: int, url: str) -> bytes:
        if response.status_code >= 400:
            raise UpstreamError(
                f"Remote server answered HTTP {response.status_code}", code="fetch_failed"
            )
        try:
            return await self._read_limited(response, max_bytes)
        except httpx.HTTPError as error:  # the body broke off (timeout, protocol error...)
            raise _fetch_failed(url, error) from error
