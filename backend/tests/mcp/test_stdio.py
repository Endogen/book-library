"""The stdio entry point as a real subprocess talking to the embedded Postgres."""

import asyncio
import json
import os
import subprocess
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI
from mcp import Client, StdioServerParameters
from mcp.client.stdio import stdio_client

from booklib.services import tokens
from tests.conftest import ADMIN_PASSWORD, BACKEND_DIR
from tests.mcp.support import call, payload, text_block


def parameters(pg_url: str, **extra: str) -> StdioServerParameters:
    env = {
        **os.environ,
        "BOOKLIB_DATABASE_URL": pg_url,
        "BOOKLIB_ADMIN_PASSWORD": ADMIN_PASSWORD,
        "BOOKLIB_SECRET_KEY": "test-secret-key-not-for-production",
        **extra,
    }
    return StdioServerParameters(
        command=sys.executable, args=["-m", "booklib.mcp_stdio"], env=env, cwd=str(BACKEND_DIR)
    )


@asynccontextmanager
async def stdio_session(pg_url: str, **extra: str) -> AsyncIterator[Client]:
    async with Client(stdio_client(parameters(pg_url, **extra))) as client:
        yield client


async def test_stdio_serves_the_same_tools_without_any_token(pg_url: str) -> None:
    async with stdio_session(pg_url) as client:
        names = {t.name for t in (await client.list_tools()).tools}
        added = payload(await call(client, "add_book", title="Over the pipe", tags=["stdio"]))
        found = payload(await call(client, "search_books", tag="stdio"))
        stats = payload(
            await call(client, "analytics_query", measures=["books"], dimensions=["tag"])
        )
        deleted = payload(
            await call(client, "delete_book", book_id=added["book"]["id"], confirm=True)
        )
    assert {"search_books", "add_book_by_barcode", "analytics_query", "delete_book"} <= names
    assert found["total"] == 1
    assert stats["totals"]["books"] == 1
    assert deleted["deleted"] is True


async def test_stdio_has_resources_and_prompts(pg_url: str) -> None:
    async with stdio_session(pg_url) as client:
        resource = await client.read_resource("codex://providers")
        prompts = {p.name for p in (await client.list_prompts()).prompts}
    assert json.loads(text_block(resource.contents[0]))
    assert "catalogue_new_books" in prompts


async def test_stdio_export_returns_a_relative_link_without_a_public_url(pg_url: str) -> None:
    async with stdio_session(pg_url) as client:
        result = payload(await call(client, "export_collection"))
    assert result["download"]["path"].startswith("/api/v1/export/download?t=")
    assert "url" not in result["download"]


async def test_stdio_uses_the_public_url_for_export_links(pg_url: str) -> None:
    async with stdio_session(pg_url, BOOKLIB_PUBLIC_URL="https://codex.example") as client:
        result = payload(await call(client, "export_collection"))
    assert result["download"]["url"].startswith("https://codex.example/api/v1/export/download?t=")


async def test_a_valid_mcp_token_is_accepted_at_start(
    pg_url: str, app: FastAPI, token: str
) -> None:
    async with stdio_session(pg_url, BOOKLIB_MCP_TOKEN=token) as client:
        assert payload(await call(client, "collection_overview"))["total_books"] == 0


def run_until_exit(pg_url: str, token: str) -> subprocess.CompletedProcess[str]:
    spec = parameters(pg_url, BOOKLIB_MCP_TOKEN=token)
    return subprocess.run(
        [spec.command, *spec.args],
        env=spec.env,
        cwd=spec.cwd,
        input="",  # stdin closed: a server that started fine would also end, so check stderr
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def test_a_wrong_mcp_token_stops_the_server_with_an_explanation(pg_url: str) -> None:
    done = run_until_exit(pg_url, "cdx_nope")
    assert done.returncode != 0
    assert "BOOKLIB_MCP_TOKEN is not a live API token" in done.stderr
    assert "Settings -> API & MCP" in done.stderr
    assert done.stdout == ""  # stdout is reserved for the protocol


async def test_a_revoked_mcp_token_is_rejected_too(pg_url: str, app: FastAPI) -> None:
    async with app.state.session_factory() as session:
        row, plaintext = await tokens.create_token(session, "gone")
        await tokens.revoke_token(session, row.id)
    done = await asyncio.to_thread(run_until_exit, pg_url, plaintext)
    assert done.returncode != 0
    assert "not a live API token" in done.stderr
