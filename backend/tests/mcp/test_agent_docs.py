"""What an agent (or a developer) reads: OpenAPI quality and the /llms.txt map."""

import httpx
from fastapi import FastAPI

from booklib.api.openapi_overlay import function_title
from tests.conftest import client_for
from tests.mcp.conftest import AppFactory

SPEC_PATH = "/api/openapi.json"


def operations(app: FastAPI) -> list[tuple[str, str, dict]]:
    """(METHOD, path, operation) of every documented /api/v1 route."""
    return [
        (method.upper(), path, op)
        for path, ops in app.openapi()["paths"].items()
        if path.startswith("/api/v1")
        for method, op in ops.items()
    ]


def test_every_route_has_an_explicit_summary_description_and_tag(app: FastAPI) -> None:
    problems = []
    for method, path, op in operations(app):
        label = f"{method} {path}"
        if op.get("summary") == function_title(method, path, op):
            problems.append(f"{label}: summary is just the function name")
        if len(op.get("description", "").strip()) < 25:
            problems.append(f"{label}: description missing or too short")
        if not op.get("tags"):
            problems.append(f"{label}: no tag")
    assert not problems, "; ".join(problems)


def test_summaries_are_short_phrases_without_a_full_stop(app: FastAPI) -> None:
    for _method, path, op in operations(app):
        assert 2 <= len(op["summary"].split()) <= 12, (path, op["summary"])
        assert not op["summary"].endswith("."), (path, op["summary"])


def test_each_tag_is_described_for_the_docs_page(app: FastAPI) -> None:
    spec = app.openapi()
    described = {tag["name"] for tag in spec.get("tags", []) if tag.get("description")}
    used = {tag for ops in spec["paths"].values() for op in ops.values() for tag in op["tags"]}
    assert used <= described, sorted(used - described)


def test_key_write_routes_carry_request_examples(app: FastAPI) -> None:
    spec = app.openapi()
    for path in ("/api/v1/books", "/api/v1/tokens", "/api/v1/auth/login"):
        body = spec["paths"][path]["post"]["requestBody"]["content"]["application/json"]
        assert body.get("examples") or body["schema"].get("examples"), path


async def test_the_docs_are_served(client: httpx.AsyncClient) -> None:
    assert (await client.get("/api/docs")).status_code == 200
    spec = (await client.get(SPEC_PATH)).json()
    assert spec["info"]["title"] == "Codex"
    assert "/api/v1/export/download" in spec["paths"]


async def test_llms_txt_is_public_plain_text(anonymous: httpx.AsyncClient) -> None:
    response = await anonymous.get("/llms.txt")
    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert response.text.startswith("# Codex")
    assert len(response.text) < 20_000  # concise: it is meant to fit in a context window


async def test_llms_txt_maps_auth_mcp_rest_and_the_query_language(
    anonymous: httpx.AsyncClient,
) -> None:
    text = (await anonymous.get("/llms.txt")).text
    for expected in (
        "Authorization: Bearer",
        "Settings -> API & MCP",
        "http://test/mcp",
        "python -m booklib.mcp_stdio",
        "BOOKLIB_MCP_REQUIRE_TOKEN",
        "codex://collection/summary",
        "catalogue_new_books",
        "`analytics_query`",
        "`GET /api/v1/books`",
        "`POST /api/v1/analytics/query`",
        "date_range",
        "barcode_exists",
        "owner-only",
    ):
        assert expected in text, expected


async def test_llms_txt_lists_every_registered_tool_and_every_route(
    anonymous: httpx.AsyncClient, app: FastAPI
) -> None:
    from booklib.mcp.registry import TOOLS

    text = (await anonymous.get("/llms.txt")).text
    assert all(f"`{name}`" in text for name in TOOLS)
    spec = app.openapi()
    for path, ops in spec["paths"].items():
        for method in ops:
            assert f"`{method.upper()} {path}`" in text, (method, path)


async def test_llms_txt_uses_the_public_url_when_configured(make_app: AppFactory) -> None:
    async with make_app(public_url="https://codex.example/") as app, client_for(app) as http:
        text = (await http.get("/llms.txt")).text
    assert "Base URL: https://codex.example\n" in text
    assert "https://codex.example/mcp" in text


async def test_the_schema_in_the_docs_has_the_overlay_applied(
    client: httpx.AsyncClient,
) -> None:
    spec = (await client.get(SPEC_PATH)).json()
    operation = spec["paths"]["/api/v1/lookup/barcode/{code}"]["get"]
    assert operation["summary"] == "Look up a barcode at the providers"
    assert operation["parameters"][0]["example"] == "9780140449136"
    assert any(tag["name"] == "lookup" for tag in spec["tags"])


async def test_removed_routes_are_gone_from_the_docs_the_agent_reads(
    app: FastAPI, anonymous: httpx.AsyncClient
) -> None:
    """/stats/* and the separate price-history route were removed (the history is in the book)."""
    paths = set(app.openapi()["paths"])
    assert not [p for p in paths if "/stats" in p or p.endswith("/price-history")]
    assert "stats" not in {tag["name"] for tag in app.openapi()["tags"]}
    text = (await anonymous.get("/llms.txt")).text
    assert "/stats" not in text and "price-history" not in text
    for url in ("/api/v1/stats/overview", "/api/v1/stats/top", "/api/v1/stats/distribution"):
        assert (await anonymous.get(url)).status_code == 404
