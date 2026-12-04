"""``python -m booklib.transfer``: backup / restore from a shell or cron."""

import json
import os
import subprocess
import sys
from pathlib import Path

import httpx
import pytest
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from booklib import transfer
from tests.conftest import BACKEND_DIR, make_settings
from tests.transfer_support import API, build_rich_library, open_archive, wipe_library


def partials(folder: Path) -> list[Path]:
    return list(folder.glob("*.part"))


async def total(http: httpx.AsyncClient) -> int:
    return (await http.get(f"{API}/books", params={"limit": 1})).json()["total"]


async def test_export_then_dry_run_then_import_then_noop(
    auth: httpx.AsyncClient,
    session: AsyncSession,
    engine: AsyncEngine,
    pg_url: str,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    library = await build_rich_library(auth, session)
    settings = make_settings(pg_url)
    target = tmp_path / "backup.codex"

    assert await transfer.run(["export", str(target)], settings) == 0
    assert json.loads(capsys.readouterr().out)["counts"]["books"] == 7
    archive = open_archive(target.read_bytes())
    assert len([n for n in archive.namelist() if n.startswith("images/")]) == 2
    assert not partials(tmp_path)

    await wipe_library(engine)
    assert await transfer.run(["import", str(target), "--dry-run"], settings) == 0
    dry = json.loads(capsys.readouterr().out)
    assert dry["dry_run"] is True and dry["imported"] == 7
    assert await total(auth) == 0

    assert await transfer.run(["import", str(target)], settings) == 0
    assert json.loads(capsys.readouterr().out)["imported"] == 7
    assert await total(auth) == 7
    assert await transfer.run(["import", str(target), "--strategy", "update"], settings) == 0
    again = json.loads(capsys.readouterr().out)
    assert (again["imported"], again["updated"], again["skipped"]) == (0, 0, 7)
    assert library["Dune"]["id"] in {
        b["id"] for b in (await auth.get(f"{API}/books")).json()["items"]
    }


async def test_settings_round_trip_through_the_cli(
    auth: httpx.AsyncClient,
    engine: AsyncEngine,
    pg_url: str,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    body = {"priority": 7, "config": {"api_key": "sk-secret", "country": "DE"}}
    assert (await auth.put(f"{API}/providers/googlebooks", json=body)).status_code == 200
    settings = make_settings(pg_url)
    target = tmp_path / "settings.codex"
    assert await transfer.run(["export", str(target)], settings) == 0
    capsys.readouterr()
    archive = open_archive(target.read_bytes())
    exported = json.loads(archive.read("provider_settings.json"))
    (google,) = [p for p in exported if p["key"] == "googlebooks"]
    assert google["config"] == {"country": "DE"} and google["priority"] == 7

    async with engine.begin() as conn:
        await conn.execute(text("DELETE FROM provider_settings"))
    assert await transfer.run(["import", str(target), "--include-settings"], settings) == 0
    assert json.loads(capsys.readouterr().out)["settings_imported"]["provider_settings"] == 1
    providers = {p["key"]: p for p in (await auth.get(f"{API}/providers")).json()}
    assert providers["googlebooks"]["priority"] == 7


async def test_export_selected_ids(
    auth: httpx.AsyncClient,
    session: AsyncSession,
    pg_url: str,
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
) -> None:
    library = await build_rich_library(auth, session)
    ids = [library["Dune"]["id"], library["Neuromancer"]["id"]]
    target = tmp_path / "some.codex"
    code = await transfer.run(
        ["export", str(target), "--ids", *ids, "--no-files"], make_settings(pg_url)
    )
    assert code == 0
    manifest = json.loads(capsys.readouterr().out)
    assert manifest["scope"] == "selection" and manifest["counts"]["books"] == 2
    assert manifest["include_files"] is False


async def test_errors_are_reported_with_a_nonzero_exit_code(
    pg_url: str, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    settings = make_settings(pg_url)
    bad = tmp_path / "bad.codex"
    bad.write_bytes(b"not an archive")
    assert await transfer.run(["import", str(bad)], settings) == 2
    assert "invalid_archive" in capsys.readouterr().err
    assert await transfer.run(["import", str(tmp_path / "missing.codex")], settings) == 2
    assert "missing.codex" in capsys.readouterr().err
    ghost = "00000000-0000-4000-8000-000000000001"
    code = await transfer.run(["export", str(tmp_path / "x.codex"), "--ids", ghost], settings)
    assert code == 2 and "book_not_found" in capsys.readouterr().err
    assert not (tmp_path / "x.codex").exists() and not partials(tmp_path)


async def test_strict_mode_fails_when_records_were_rejected(
    pg_url: str, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    from tests.transfer_support import build_archive

    path = tmp_path / "partly.codex"
    path.write_bytes(build_archive(books_text='{"title": "Ok"}\n{"title": 5}\n'))
    settings = make_settings(pg_url)
    assert await transfer.run(["import", str(path)], settings) == 0
    assert len(json.loads(capsys.readouterr().out)["errors"]) == 1
    assert await transfer.run(["import", str(path), "--strict"], settings) == 1


async def test_csv_import_subcommand(
    auth: httpx.AsyncClient, pg_url: str, tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    path = tmp_path / "books.csv"
    path.write_text("title,authors\nA Book,An Author\n", encoding="utf-8")
    assert await transfer.run(["import-csv", str(path)], make_settings(pg_url)) == 0
    assert json.loads(capsys.readouterr().out)["imported"] == 1
    assert await total(auth) == 1


def test_runs_as_a_module_from_a_shell(pg_url: str, tmp_path: Path) -> None:
    env = {**os.environ, "BOOKLIB_DATABASE_URL": pg_url}
    target = tmp_path / "shell.codex"
    done = subprocess.run(
        [sys.executable, "-m", "booklib.transfer", "export", str(target)],
        cwd=BACKEND_DIR,
        env=env,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert done.returncode == 0, done.stderr
    assert open_archive(target.read_bytes()).namelist()[0] == "books.jsonl"
    usage = subprocess.run(
        [sys.executable, "-m", "booklib.transfer", "--help"], cwd=BACKEND_DIR, env=env,
        capture_output=True, text=True, timeout=60,
    )  # fmt: skip
    assert "export" in usage.stdout and "import" in usage.stdout
