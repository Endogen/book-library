"""Operational guards: per-token rate limit, request size, structured call logging."""

import json
import logging

import httpx2
import pytest
from fastapi import FastAPI

from tests.mcp.conftest import AppFactory, new_token
from tests.mcp.support import URL, call, connect, http_client, payload, rpc


def _code(response: httpx2.Response) -> int | None:
    return response.json().get("error", {}).get("code")


async def test_the_rate_limit_is_per_token_and_says_when_to_retry(make_app: AppFactory) -> None:
    async with make_app(mcp_rate_limit_per_min=3) as app:
        _, busy = await new_token(app, "busy")
        _, quiet = await new_token(app, "quiet")
        codes = [_code(await rpc(app, "tools/list", token=busy)) for _ in range(5)]
        limited = await rpc(app, "tools/list", token=busy)
        other = await rpc(app, "tools/list", token=quiet)
    assert codes == [None, None, None, -32002, -32002]
    assert "retry in" in limited.json()["error"]["message"]
    assert limited.json()["error"]["data"]["retry_after_s"] >= 1
    assert _code(other) is None  # another token has its own budget


async def test_rate_limit_zero_disables_it(make_app: AppFactory) -> None:
    async with make_app(mcp_rate_limit_per_min=0) as app:
        _, plaintext = await new_token(app)
        codes = [_code(await rpc(app, "tools/list", token=plaintext)) for _ in range(30)]
    assert set(codes) == {None}


async def test_an_oversized_request_is_refused_before_it_is_parsed(make_app: AppFactory) -> None:
    async with make_app(mcp_max_request_kb=16) as app:
        _, plaintext = await new_token(app)
        body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"pad": "x" * 40_000}}
        async with http_client(app, plaintext) as http:
            response = await http.post(
                URL,
                content=json.dumps(body),
                headers={
                    "Accept": "application/json, text/event-stream",
                    "Content-Type": "application/json",
                },
            )
    assert response.status_code == 413


async def test_every_tool_call_is_logged_with_name_token_id_duration_and_outcome(
    app: FastAPI, token: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="booklib.mcp")
    async with connect(app, token) as client:
        await call(client, "collection_overview")
        failed = await call(client, "get_book", book_id="not-a-uuid")
    assert failed.is_error
    records = [r for r in caplog.records if r.name == "booklib.mcp" and hasattr(r, "tool")]
    extras = [r.__dict__ for r in records]  # logging puts the `extra` fields there
    by_tool = {e["tool"]: e for e in extras}
    assert by_tool["collection_overview"]["ok"] is True
    assert by_tool["get_book"]["ok"] is False
    assert by_tool["collection_overview"]["duration_ms"] >= 0
    token_ids = {e["token"] for e in extras}
    assert len(token_ids) == 1 and uuid_like(token_ids.pop())


def uuid_like(value: str) -> bool:
    return len(value) == 36 and value.count("-") == 4


async def test_logs_never_contain_the_token_or_book_content(
    app: FastAPI, token: str, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO)  # the SDK *client* echoes arguments at DEBUG; not our server
    async with connect(app, token) as client:
        payload(await call(client, "add_book", title="Very Private Diary Title"))
    assert token not in caplog.text
    assert "Very Private Diary Title" not in caplog.text


async def test_a_blocked_write_is_not_counted_as_a_successful_call(
    make_app: AppFactory, caplog: pytest.LogCaptureFixture
) -> None:
    caplog.set_level(logging.INFO, logger="booklib.mcp")
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        with pytest.raises(Exception, match="API token"):
            await call(client, "add_book", title="x")
    assert not [r for r in caplog.records if getattr(r, "tool", None) == "add_book"]
