"""Helpers: connect the SDK client to the app over ASGI, call tools, read results."""

import json
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

import httpx2
import pytest
from fastapi import FastAPI
from mcp import Client
from mcp.client.streamable_http import streamable_http_client
from mcp.shared.exceptions import MCPError
from mcp_types import CallToolResult, TextContent, TextResourceContents

URL = "http://test/mcp"


def http_client(app: FastAPI, token: str | None = None) -> httpx2.AsyncClient:
    headers = {"Authorization": f"Bearer {token}"} if token else {}
    return httpx2.AsyncClient(
        transport=httpx2.ASGITransport(app=app), base_url="http://test", headers=headers
    )


@asynccontextmanager
async def connect(
    app: FastAPI, token: str | None = None, *, mode: str = "legacy"
) -> AsyncIterator[Client]:
    """A connected MCP client (``mode``: legacy handshake or the 2026 'auto' protocol)."""
    async with http_client(app, token) as http:
        transport = streamable_http_client(URL, http_client=http)
        async with Client(transport, mode=mode) as client:
            yield client


async def call(client: Client, name: str, **arguments: Any) -> CallToolResult:
    return await client.call_tool(name, arguments)


def payload(result: CallToolResult) -> dict[str, Any]:
    """The structured content of a successful call."""
    assert not result.is_error, text_of(result)
    assert result.structured_content is not None
    return result.structured_content


def text_block(block: object) -> str:
    """The text of a content block or resource entry that must be text."""
    assert isinstance(block, TextContent | TextResourceContents), block
    return block.text


def text_of(result: CallToolResult) -> str:
    return "\n".join(block.text for block in result.content if hasattr(block, "text"))


async def rpc(
    app: FastAPI,
    method: str,
    params: dict[str, Any] | None = None,
    token: str | None = None,
    headers: dict[str, str] | None = None,
) -> httpx2.Response:
    """One raw JSON-RPC POST (no handshake needed on the stateless server)."""
    body = {"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}}
    sent = {"Accept": "application/json, text/event-stream", **(headers or {})}
    if token:
        sent["Authorization"] = f"Bearer {token}"
    async with http_client(app) as http:
        return await http.post(
            URL, content=json.dumps(body), headers={**sent, "Content-Type": "application/json"}
        )


async def expect_error(awaitable: Any) -> MCPError:
    with pytest.raises(MCPError) as caught:
        await awaitable
    return caught.value
