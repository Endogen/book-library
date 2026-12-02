"""Fake upstream web for provider tests: canned responses served through httpx.MockTransport."""

import json
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import httpx

FIXTURES = Path(__file__).resolve().parent.parent / "fixtures" / "providers"
ISBN = "9780140449136"  # Crime and Punishment, Penguin Classics


def fixture_bytes(name: str) -> bytes:
    return (FIXTURES / name).read_bytes()


def fixture_json(name: str) -> Any:
    return json.loads(fixture_bytes(name))


@dataclass
class Route:
    method: str
    host: str
    path: str
    query: dict[str, str]
    responses: list[httpx.Response | Callable[[httpx.Request], httpx.Response]]
    calls: list[httpx.Request] = field(default_factory=list)

    def matches(self, request: httpx.Request, host: str) -> bool:
        params = dict(request.url.params)
        return (
            request.method == self.method
            and host == self.host
            and request.url.path == self.path
            and all(params.get(key) == value for key, value in self.query.items())
        )

    def answer(self, request: httpx.Request) -> httpx.Response:
        self.calls.append(request)
        index = min(len(self.calls), len(self.responses)) - 1
        response = self.responses[index]
        return response(request) if callable(response) else response


class FakeWeb:
    """Register routes with ``on``; every request is recorded. Unknown URLs answer 404."""

    def __init__(self) -> None:
        self.routes: list[Route] = []
        self.unmatched: list[httpx.Request] = []
        self.sleeps: list[float] = []
        self.transport = httpx.MockTransport(self._handle)

    async def sleep(self, seconds: float) -> None:
        self.sleeps.append(seconds)

    def on(
        self,
        url: str,
        *,
        method: str = "GET",
        query: dict[str, str] | None = None,
        file: str | None = None,
        json_body: Any = None,
        text: str | None = None,
        content: bytes | None = None,
        status: int = 200,
        headers: dict[str, str] | None = None,
        then: list[httpx.Response] | None = None,
        handler: Callable[[httpx.Request], httpx.Response] | None = None,
    ) -> Route:
        """Answer ``url`` (query string ignored) with a fixture file, JSON, text or a handler.

        ``then`` lists further responses for the 2nd, 3rd ... call (the last one repeats).
        """
        parts = httpx.URL(url)
        if file is not None:
            content = fixture_bytes(file)
        first = handler or httpx.Response(
            status,
            json=json_body if content is None and text is None else None,
            text=text,
            content=content if text is None else None,
            headers=headers,
        )
        route = Route(method, parts.host, parts.path, query or {}, [first, *(then or [])])
        self.routes.append(route)
        return route

    def _handle(self, request: httpx.Request) -> httpx.Response:
        host = request.headers.get("host", request.url.host).split(":")[0]
        for route in reversed(self.routes):  # later registrations override earlier ones
            if route.matches(request, host):
                return route.answer(request)
        self.unmatched.append(request)
        return httpx.Response(404, text="not mocked")

    @property
    def requests(self) -> list[httpx.Request]:
        return [call for route in self.routes for call in route.calls]


def response(status: int, **kwargs: Any) -> httpx.Response:
    return httpx.Response(status, **kwargs)
