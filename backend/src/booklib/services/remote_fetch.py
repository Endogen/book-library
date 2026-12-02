"""SSRF-safe download of remote resources (cover images, provider assets).

Every hop (including redirects) is validated: http(s) only, and *all* addresses the host
resolves to must be globally routable (no loopback / private / link-local / reserved).
The connection is pinned to the validated IP so a DNS rebind cannot swap it afterwards.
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
    return sorted({info[4][0] for info in infos})


def _blocked(url: str) -> ValidationFailed:
    return ValidationFailed(
        f"URL '{url}' is not allowed: only public http(s) hosts can be fetched",
        code="url_not_allowed",
    )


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

    async def _validated_address(self, url: str) -> tuple[httpx.URL, str]:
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
        return httpx.URL(url), addresses[0]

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
                parsed, address = await self._validated_address(url)
                request = self._pinned_request(parsed, address)
                response = await self._send(client, request, url)
                if response.is_redirect and "location" in response.headers:
                    url = urljoin(url, response.headers["location"])
                    await response.aclose()
                    continue
                try:
                    if response.status_code >= 400:
                        raise UpstreamError(
                            f"Remote server answered HTTP {response.status_code}",
                            code="fetch_failed",
                        )
                    return await self._read_limited(response, max_bytes)
                finally:
                    await response.aclose()
        raise UpstreamError("Too many redirects", code="fetch_failed")

    @staticmethod
    async def _send(client: httpx.AsyncClient, request: httpx.Request, url: str) -> httpx.Response:
        try:
            return await client.send(request, stream=True)
        except httpx.HTTPError as error:
            raise UpstreamError(f"Could not fetch '{url}': {error}", code="fetch_failed") from error
