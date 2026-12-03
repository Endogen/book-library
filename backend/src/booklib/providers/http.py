"""Shared HTTP client for providers: polite rate limiting, retry/backoff, TTL cache, size guard.

Every provider talks to its upstream through ``ProviderHttp`` so error handling is uniform:
failures surface as ``ProviderError`` whose message is safe to show to the user (it never
contains URLs, headers or secret values).
"""

import asyncio
import json
import time
from collections import OrderedDict
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass
from typing import Any

import httpx

USER_AGENT = "Codex-Library/1.0 (personal book library; metadata lookup)"
RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})
MAX_RETRY_AFTER_S = 5.0
Sleep = Callable[[float], Awaitable[None]]
Params = Mapping[str, str | int]


class ProviderError(Exception):
    """An upstream problem. ``str(error)`` is user-presentable and secret-free."""


@dataclass(frozen=True)
class RawResponse:
    status: int
    body: bytes

    @property
    def text(self) -> str:
        return self.body.decode("utf-8", errors="replace")

    def json(self) -> Any:
        try:
            return json.loads(self.body)
        except ValueError as error:
            raise ProviderError("The provider answered with invalid JSON") from error


def redact(text: str, secrets: Iterable[str]) -> str:
    for secret in secrets:
        if secret:
            text = text.replace(secret, "***")
    return text


class _TtlCache:
    def __init__(self, ttl_s: float, max_entries: int, clock: Callable[[], float]) -> None:
        self._ttl = ttl_s
        self._max = max_entries
        self._clock = clock
        self._items: OrderedDict[Any, tuple[float, RawResponse]] = OrderedDict()

    def get(self, key: Any) -> RawResponse | None:
        entry = self._items.get(key)
        if entry is None:
            return None
        if entry[0] < self._clock():
            del self._items[key]
            return None
        self._items.move_to_end(key)
        return entry[1]

    def put(self, key: Any, value: RawResponse) -> None:
        if self._ttl <= 0:
            return
        self._items[key] = (self._clock() + self._ttl, value)
        self._items.move_to_end(key)
        while len(self._items) > self._max:
            self._items.popitem(last=False)


class _RateLimiter:
    """At most one request per ``interval`` seconds for each limiter key."""

    def __init__(self, scale: float, clock: Callable[[], float], sleep: Sleep) -> None:
        self._scale = scale
        self._clock = clock
        self._sleep = sleep
        self._next_slot: dict[str, float] = {}
        self._lock = asyncio.Lock()

    async def wait(self, key: str, interval: float) -> None:
        interval *= self._scale
        if interval <= 0:
            return
        async with self._lock:
            now = self._clock()
            slot = max(now, self._next_slot.get(key, now))
            self._next_slot[key] = slot + interval
        if slot > now:
            await self._sleep(slot - now)


class ProviderHttp:
    def __init__(
        self,
        *,
        transport: httpx.AsyncBaseTransport | None = None,
        timeout_s: float = 7.0,
        max_bytes: int = 2_000_000,
        cache_ttl_s: float = 600.0,
        cache_max_entries: int = 256,
        retries: int = 2,
        backoff_s: float = 0.5,
        min_interval_scale: float = 1.0,
        sleep: Sleep = asyncio.sleep,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._client = httpx.AsyncClient(
            transport=transport,
            timeout=timeout_s,
            follow_redirects=True,
            max_redirects=3,
            headers={"User-Agent": USER_AGENT},
        )
        self._max_bytes = max_bytes
        self._retries = retries
        self._backoff = backoff_s
        self._sleep = sleep
        self._cache = _TtlCache(cache_ttl_s, cache_max_entries, clock)
        self._limiter = _RateLimiter(min_interval_scale, clock, sleep)

    async def aclose(self) -> None:
        await self._client.aclose()

    async def get_json(self, url: str, **options: Any) -> Any:
        raw = await self.request("GET", url, **options)
        return None if raw is None else raw.json()

    async def get_text(self, url: str, **options: Any) -> str | None:
        raw = await self.request("GET", url, **options)
        return None if raw is None else raw.text

    async def post_json(self, url: str, *, json_body: Any, **options: Any) -> Any:
        raw = await self.request("POST", url, json_body=json_body, **options)
        return None if raw is None else raw.json()

    async def request(
        self,
        method: str,
        url: str,
        *,
        params: Params | None = None,
        headers: Mapping[str, str] | None = None,
        json_body: Any = None,
        content: bytes | None = None,
        limiter: str = "default",
        interval: float = 0.0,
        cache: bool = True,
        allow_404: bool = False,
        secrets: Iterable[str] = (),
    ) -> RawResponse | None:
        """Send a request; returns None on 404 when ``allow_404``. Raises ``ProviderError``."""
        secret_list = [s for s in secrets if s]
        body = content if content is not None else _encode(json_body)
        key = (method, url, tuple(sorted((params or {}).items())), _frozen(headers), body)
        if cache and (hit := self._cache.get(key)) is not None:
            return self._unwrap(hit, allow_404, secret_list)
        sent = httpx.Request(method, url, params=params, headers=headers, content=body)
        raw = await self._send_with_retries(sent, limiter, interval)
        if cache and (raw.status < 300 or raw.status == 404):
            self._cache.put(key, raw)
        return self._unwrap(raw, allow_404, secret_list)

    @staticmethod
    def _unwrap(raw: RawResponse, allow_404: bool, secrets: list[str]) -> RawResponse | None:
        if raw.status < 300:
            return raw
        if raw.status == 404 and allow_404:
            return None
        raise ProviderError(_status_message(raw, secrets))

    async def _send_with_retries(
        self, request: httpx.Request, limiter: str, interval: float
    ) -> RawResponse:
        attempt = 0
        while True:
            await self._limiter.wait(limiter, interval)
            retry_after: float | None = None
            try:
                raw, retry_after = await self._send_once(request)
            except httpx.TransportError as error:
                if attempt >= self._retries:
                    raise ProviderError(_transport_message(error)) from error
            else:
                if raw.status not in RETRYABLE_STATUS or attempt >= self._retries:
                    return raw
            attempt += 1
            await self._sleep(retry_after if retry_after is not None else self._delay(attempt))

    def _delay(self, attempt: int) -> float:
        return self._backoff * 2 ** (attempt - 1)

    async def _send_once(self, request: httpx.Request) -> tuple[RawResponse, float | None]:
        try:
            return await self._exchange(request)
        except httpx.TooManyRedirects as error:
            raise ProviderError("The provider redirected too many times") from error
        except httpx.DecodingError as error:  # not retried: a retry gets the same bytes
            raise ProviderError("The provider's response could not be decoded") from error

    async def _exchange(self, request: httpx.Request) -> tuple[RawResponse, float | None]:
        response = await self._client.send(_copy(request), stream=True)
        try:
            body = await self._read_limited(response)
            return RawResponse(response.status_code, body), _retry_after(response)
        finally:
            await response.aclose()

    async def _read_limited(self, response: httpx.Response) -> bytes:
        chunks: list[bytes] = []
        total = 0
        async for chunk in response.aiter_bytes():
            total += len(chunk)
            if total > self._max_bytes:
                raise ProviderError("The provider's response was too large")
            chunks.append(chunk)
        return b"".join(chunks)


def _encode(json_body: Any) -> bytes | None:
    return None if json_body is None else json.dumps(json_body, separators=(",", ":")).encode()


def _frozen(headers: Mapping[str, str] | None) -> tuple[tuple[str, str], ...]:
    return tuple(sorted((headers or {}).items()))


def _copy(request: httpx.Request) -> httpx.Request:
    """A fresh request per attempt (a sent request's stream cannot be reused)."""
    return httpx.Request(
        request.method, request.url, headers=request.headers, content=request.content
    )


def _retry_after(response: httpx.Response) -> float | None:
    value = response.headers.get("retry-after", "")
    if response.status_code in RETRYABLE_STATUS and value.strip().isdigit():
        return min(float(value), MAX_RETRY_AFTER_S)
    return None


def _transport_message(error: httpx.TransportError) -> str:
    if isinstance(error, httpx.TimeoutException):
        return "The provider did not answer in time"
    return "Could not connect to the provider"


def _status_message(raw: RawResponse, secrets: list[str]) -> str:
    status = raw.status
    if status in (401, 403):
        base = f"The provider rejected the credentials or access (HTTP {status})"
    elif status == 429:
        base = "The provider's rate limit or quota is exhausted (HTTP 429)"
    elif status >= 500:
        base = f"The provider is unavailable (HTTP {status})"
    else:
        base = f"The provider answered HTTP {status}"
    detail = _error_detail(raw.text)
    return redact(f"{base}: {detail}" if detail else base, secrets)


def _error_detail(text: str) -> str:
    """A short human message from a JSON error body; never raw HTML or long payloads."""
    try:
        data = json.loads(text)
    except ValueError:
        return ""
    return _first_message(data)[:200]


def _first_message(data: Any) -> str:
    if isinstance(data, str):
        return data
    if isinstance(data, dict):
        keys = ("message", "errorMessage", "Message", "error", "errors", "Errors")
        return next((m for key in keys if (m := _first_message(data.get(key)))), "")
    if isinstance(data, list):
        return next((m for item in data if (m := _first_message(item))), "")
    return ""
