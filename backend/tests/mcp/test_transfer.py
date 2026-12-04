"""Export links and CSV import through the tools, and the signed download route."""

import base64
import io
import json
import time
import uuid
import zipfile
from unittest.mock import patch

import httpx
from fastapi import FastAPI
from itsdangerous import TimestampSigner, URLSafeTimedSerializer

from booklib.services import export_links, tokens
from tests.conftest import client_for
from tests.mcp.conftest import new_token
from tests.mcp.support import call, connect, payload, text_of

CSV = "Title,Author,ISBN13\nDune,Frank Herbert,9780441172719\nNeuromancer,William Gibson,\n"


def titles_in(archive: bytes) -> list[str]:
    with zipfile.ZipFile(io.BytesIO(archive)) as opened:
        lines = opened.read("books.jsonl").decode().splitlines()
    return sorted(json.loads(line)["title"] for line in lines)


async def download(app: FastAPI, path: str) -> httpx.Response:
    async with client_for(app) as plain:  # no cookie, no bearer: the link is the credential
        return await plain.get(path)


async def test_export_hands_out_a_signed_link_that_downloads_the_archive(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        result = payload(await call(client, "export_collection"))
    assert result["download"]["url"].startswith("http://test/api/v1/export/download?t=")
    assert result["estimate"]["books"] == len(library)
    assert result["expires_in_s"] == 600
    assert "inline" not in result
    response = await download(app, result["download"]["path"])
    assert response.status_code == 200
    assert ".codex" in response.headers["content-disposition"]
    assert response.headers["cache-control"] == "no-store"
    assert int(response.headers["content-length"]) == len(response.content)
    assert len(titles_in(response.content)) == len(library)


async def test_export_of_a_selection_contains_only_those_books(
    app: FastAPI, token: str, library: dict
) -> None:
    ids = [library["Dune"]["id"], library["Neuromancer"]["id"]]
    async with connect(app, token) as client:
        result = payload(await call(client, "export_collection", book_ids=ids))
    response = await download(app, result["download"]["path"])
    assert titles_in(response.content) == ["Dune", "Neuromancer"]


async def test_export_names_unknown_book_ids(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        result = await call(
            client, "export_collection", book_ids=["00000000-0000-0000-0000-000000000000"]
        )
    assert result.is_error
    assert "do not exist" in text_of(result)
    assert "search_books" in text_of(result)


async def test_a_small_export_can_be_returned_inline(
    app: FastAPI, token: str, library: dict
) -> None:
    async with connect(app, token) as client:
        result = payload(
            await call(
                client,
                "export_collection",
                book_ids=[library["Dune"]["id"]],
                inline_base64=True,
                include_files=False,
                include_images=False,
            )
        )
    archive = base64.b64decode(result["inline"]["base64"])
    assert titles_in(archive) == ["Dune"]
    assert result["inline"]["filename"].endswith(".codex")


async def test_a_tampered_link_is_refused(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        path = payload(await call(client, "export_collection"))["download"]["path"]
    response = await download(app, path[:-3] + "xyz")
    assert response.status_code == 401
    assert "export_collection" in response.json()["error"]["message"]


async def test_an_expired_link_is_refused(app: FastAPI, library: dict) -> None:
    secret = app.state.settings.secret_key.get_secret_value()
    issued_long_ago = int(time.time()) - 10_000
    with patch.object(TimestampSigner, "get_timestamp", return_value=issued_long_ago):
        stale = URLSafeTimedSerializer(secret, salt=export_links.SALT).dumps(
            {"ids": None, "files": True, "images": True}
        )
    response = await download(app, f"{export_links.DOWNLOAD_PATH}?t={stale}")
    assert response.status_code == 401


async def test_a_link_works_once_and_then_is_spent(app: FastAPI, token: str, library: dict) -> None:
    async with connect(app, token) as client:
        path = payload(await call(client, "export_collection"))["download"]["path"]
    first = await download(app, path)
    assert first.status_code == 200
    replay = await download(app, path)
    assert replay.status_code == 401
    assert "already been used" in replay.json()["error"]["message"]
    assert "export_collection" in replay.json()["error"]["message"]


async def test_revoking_the_issuing_token_kills_its_unused_links(
    app: FastAPI, library: dict
) -> None:
    token_id, plaintext = await new_token(app, "issuer")
    _, bystander = await new_token(app, "bystander")
    async with connect(app, plaintext) as client:
        doomed = payload(await call(client, "export_collection"))["download"]["path"]
    async with connect(app, bystander) as client:
        unrelated = payload(await call(client, "export_collection"))["download"]["path"]
    async with app.state.session_factory() as session:
        await tokens.revoke_token(session, uuid.UUID(token_id))
    refused = await download(app, doomed)
    assert refused.status_code == 401
    assert "revoked" in refused.json()["error"]["message"]
    assert (await download(app, unrelated)).status_code == 200


async def test_a_link_without_the_issuer_or_nonce_of_this_format_is_refused(
    app: FastAPI, library: dict
) -> None:
    secret = app.state.settings.secret_key.get_secret_value()
    old_format = URLSafeTimedSerializer(secret, salt=export_links.SALT).dumps(
        {"ids": None, "files": True, "images": True}
    )
    response = await download(app, f"{export_links.DOWNLOAD_PATH}?t={old_format}")
    assert response.status_code == 401


def test_spent_links_are_remembered_only_until_they_would_have_expired() -> None:
    now = [100.0]
    spent = export_links.SpentLinks(clock=lambda: now[0])
    assert spent.consume("n1", ttl_s=600) is True
    assert spent.consume("n1", ttl_s=600) is False
    now[0] += 601
    assert spent.consume("n2", ttl_s=600) is True  # also prunes n1
    assert len(spent) == 1


async def test_the_download_route_needs_a_token_parameter(app: FastAPI) -> None:
    assert (await download(app, export_links.DOWNLOAD_PATH)).status_code == 422


async def test_csv_import_defaults_to_a_dry_run_that_changes_nothing(
    app: FastAPI, token: str
) -> None:
    async with connect(app, token) as client:
        preview = payload(await call(client, "import_books_from_csv_text", csv_text=CSV))
        total = payload(await call(client, "search_books"))["total"]
    assert preview["imported"] == 2
    assert preview["summary"].startswith("DRY RUN")
    assert "dry_run=false" in preview["summary"]
    assert len(preview["items_preview"]) == 2
    assert total == 0


async def test_csv_import_applies_and_is_idempotent(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        done = payload(
            await call(client, "import_books_from_csv_text", csv_text=CSV, dry_run=False)
        )
        again = payload(
            await call(client, "import_books_from_csv_text", csv_text=CSV, dry_run=False)
        )
        total = payload(await call(client, "search_books"))["total"]
    assert done["imported"] == 2
    assert again["imported"] == 0 and again["skipped"] == 2
    assert total == 2


async def test_csv_import_maps_unusual_headers(app: FastAPI, token: str) -> None:
    csv_text = "Name,Writer\nDune,Frank Herbert\n"
    async with connect(app, token) as client:
        done = payload(
            await call(
                client,
                "import_books_from_csv_text",
                csv_text=csv_text,
                dry_run=False,
                mapping={"Name": "title", "Writer": "authors"},
            )
        )
        found = payload(await call(client, "search_books", author="Frank Herbert"))
    assert done["imported"] == 1
    assert found["total"] == 1


async def test_oversized_csv_text_is_refused_with_advice(app: FastAPI, token: str) -> None:
    async with connect(app, token) as client:
        result = await call(
            client, "import_books_from_csv_text", csv_text="title\n" + "x" * 1_100_000
        )
    assert result.is_error
    assert "split" in text_of(result)
