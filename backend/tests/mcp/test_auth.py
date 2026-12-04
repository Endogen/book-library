"""The auth matrix: no token, bad token, revoked token, read vs write, open mode."""

import uuid
from typing import Any

import httpx2
from fastapi import FastAPI

from booklib.services import tokens
from tests.mcp.conftest import AppFactory, new_token
from tests.mcp.support import call, connect, expect_error, payload, rpc


def _message(response: httpx2.Response) -> str:
    return response.json()["error"]["message"]


async def test_no_token_is_a_json_rpc_401_that_says_where_to_create_one(app: FastAPI) -> None:
    response = await rpc(app, "tools/list")
    assert response.status_code == 401
    assert response.headers["www-authenticate"] == "Bearer"
    assert response.json()["jsonrpc"] == "2.0"
    assert "Settings -> API & MCP" in _message(response)
    assert "Authorization: Bearer" in _message(response)


async def test_an_unknown_token_is_rejected_with_a_distinct_message(app: FastAPI) -> None:
    response = await rpc(app, "tools/list", token="cdx_not-a-real-token")
    assert response.status_code == 401
    assert "not accepted" in _message(response)
    assert "Settings -> API & MCP" in _message(response)


async def test_a_revoked_token_stops_working_immediately(app: FastAPI, token: str) -> None:
    assert (await rpc(app, "tools/list", token=token)).status_code == 200
    async with app.state.session_factory() as session:
        (live,) = await tokens.list_tokens(session)
        await tokens.revoke_token(session, live.id)
    response = await rpc(app, "tools/list", token=token)
    assert response.status_code == 401
    assert "revoked" in _message(response)


async def test_a_valid_token_lists_and_calls_tools(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        result = await call(client, "collection_overview")
    assert payload(result)["total_books"] == 0


async def test_repeated_bad_tokens_from_one_client_are_throttled(app: FastAPI) -> None:
    statuses = [(await rpc(app, "tools/list", token="cdx_guess")).status_code for _ in range(22)]
    assert statuses[:20] == [401] * 20
    assert statuses[-1] == 429


async def test_behind_a_trusted_proxy_the_throttle_counts_the_real_client(
    make_app: AppFactory,
) -> None:
    async with make_app(trust_proxy=True) as app:
        _, good = await new_token(app)

        async def bad_from(address: str) -> int:
            headers = {"X-Forwarded-For": address}
            return (await rpc(app, "tools/list", token="cdx_guess", headers=headers)).status_code

        assert [await bad_from("203.0.113.7") for _ in range(21)][-1] == 429
        # another client behind the same proxy is not locked out by it
        headers = {"X-Forwarded-For": "198.51.100.2"}
        other = await rpc(app, "tools/list", token=good, headers=headers)
        assert other.status_code == 200
        assert await bad_from("198.51.100.2") == 401


async def test_open_mode_serves_read_tools_without_a_token(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        assert payload(await call(client, "collection_overview"))["total_books"] == 0
        listed = await call(client, "search_books")
        assert payload(listed)["total"] == 0


async def test_open_mode_still_demands_a_token_for_writes_and_quota(
    make_app: AppFactory,
) -> None:
    async with make_app(mcp_require_token=False) as app, connect(app) as client:
        calls: list[tuple[str, dict[str, Any]]] = [
            ("add_book", {"title": "Nope"}),
            ("delete_book", {"book_id": str(uuid.uuid4()), "confirm": True}),
            ("lookup_barcode", {"barcode": "9780140449136"}),
            ("export_collection", {}),
        ]
        for name, args in calls:
            error = await expect_error(call(client, name, **args))
            assert error.error.code == -32001, name
            assert "API token" in error.error.message, name
            assert "Settings -> API & MCP" in error.error.message, name


async def test_open_mode_rejects_a_bad_token_instead_of_downgrading_to_anonymous(
    make_app: AppFactory,
) -> None:
    async with make_app(mcp_require_token=False) as app:
        assert (await rpc(app, "tools/list")).status_code == 200
        assert (await rpc(app, "tools/list", token="cdx_wrong")).status_code == 401


async def test_open_mode_token_holder_can_write(make_app: AppFactory) -> None:
    async with make_app(mcp_require_token=False) as app:
        _, plaintext = await new_token(app)
        async with connect(app, plaintext) as client:
            added = payload(await call(client, "add_book", title="Allowed"))
    assert added["book"]["title"] == "Allowed"
