"""Backup / restore from a shell or cron.

    uv run python -m booklib.transfer export backup.codex [--ids ID ...] [--no-files] [--no-images]
    uv run python -m booklib.transfer import backup.codex [--dry-run] [--strategy skip|update]
                                                          [--include-settings] [--strict]
    uv run python -m booklib.transfer import-csv books.csv [--dry-run] [--strategy skip|update]
                                                           [--source auto|goodreads|generic]

The database comes from ``BOOKLIB_DATABASE_URL`` (like the server). Results are printed as JSON.
Exit codes: 0 ok, 1 ``--strict`` and some records were rejected, 2 the operation failed.
"""

import argparse
import asyncio
import json
import shutil
import sys
import uuid
import zipfile
from collections.abc import Sequence
from pathlib import Path
from typing import IO

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from booklib.config import Settings
from booklib.db import make_engine, make_session_factory
from booklib.errors import AppError
from booklib.exporting.export import ExportOptions
from booklib.exporting.importer import ImportOptions
from booklib.exporting.reader import ArchiveLimits
from booklib.exporting.sources.columns import parse_mapping
from booklib.providers.builtin import build_builtin_registry
from booklib.providers.http import ProviderHttp
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.transfer import Strategy
from booklib.services import transfer


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(prog="python -m booklib.transfer", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    export = commands.add_parser("export", help="write a .codex archive")
    export.add_argument("path", type=Path)
    export.add_argument("--ids", nargs="+", metavar="ID", help="only these books (default: all)")
    export.add_argument("--no-files", action="store_true", help="leave digital copies out")
    export.add_argument("--no-images", action="store_true", help="leave covers out")
    for name, helptext in (("import", "read a .codex archive"), ("import-csv", "read a CSV file")):
        sub = commands.add_parser(name, help=helptext)
        sub.add_argument("path", type=Path)
        sub.add_argument("--dry-run", action="store_true", help="report only, change nothing")
        sub.add_argument("--strategy", choices=[s.value for s in Strategy], default="skip")
        sub.add_argument("--strict", action="store_true", help="exit 1 if records were rejected")
        if name == "import":
            sub.add_argument("--include-settings", action="store_true")
        else:
            sub.add_argument("--source", choices=["auto", "goodreads", "generic"], default="auto")
            sub.add_argument("--mapping", help='JSON {"csv header": "book field"}')
    return parser


def _atomic_copy(source: IO[bytes], target: Path) -> None:
    partial = target.with_name(target.name + ".part")
    try:
        with partial.open("wb") as out:
            shutil.copyfileobj(source, out)
        partial.replace(target)
    finally:
        partial.unlink(missing_ok=True)


def _manifest_of(path: Path) -> str:
    with zipfile.ZipFile(path) as archive:
        return archive.read("manifest.json").decode()


async def _export(
    args: argparse.Namespace,
    factory: async_sessionmaker[AsyncSession],
    registry: ProviderRegistry,
) -> int:
    ids = tuple(dict.fromkeys(uuid.UUID(i) for i in args.ids)) if args.ids else None
    options = ExportOptions(ids, not args.no_files, not args.no_images)
    source = await transfer.export_archive(factory, registry, options)
    with source:
        _atomic_copy(source, args.path)
    print(_manifest_of(args.path))
    return 0


def _report(result_json: str, errors: int, strict: bool) -> int:
    print(result_json)
    return 1 if strict and errors else 0


async def _import(
    args: argparse.Namespace,
    factory: async_sessionmaker[AsyncSession],
    settings: Settings,
    registry: ProviderRegistry,
) -> int:
    options = ImportOptions(Strategy(args.strategy), args.dry_run, args.include_settings)
    limits = ArchiveLimits.from_settings(settings)
    with args.path.open("rb") as source:
        async with factory() as session:
            result = await transfer.import_archive(session, source, options, limits, registry)
    return _report(result.model_dump_json(indent=2), len(result.errors), args.strict)


async def _import_csv(args: argparse.Namespace, factory: async_sessionmaker[AsyncSession]) -> int:
    options = ImportOptions(Strategy(args.strategy), args.dry_run)
    mapping = parse_mapping(json.loads(args.mapping)) if args.mapping else None
    flavour = None if args.source == "auto" else args.source
    with args.path.open("rb") as source:
        async with factory() as session:
            result = await transfer.import_csv(
                session, source, options, flavour=flavour, mapping=mapping
            )
    return _report(result.model_dump_json(indent=2), len(result.errors), args.strict)


async def run(argv: Sequence[str] | None = None, settings: Settings | None = None) -> int:
    args = build_parser().parse_args(argv)
    settings = settings or Settings()
    engine = make_engine(settings.database_url)
    factory = make_session_factory(engine)
    # The providers' config schemas decide which settings travel; no request is ever sent.
    http = ProviderHttp()
    registry = build_builtin_registry(http)
    try:
        if args.command == "export":
            return await _export(args, factory, registry)
        if args.command == "import":
            return await _import(args, factory, settings, registry)
        return await _import_csv(args, factory)
    except (AppError, OSError, ValueError, zipfile.BadZipFile) as error:
        print(f"error: {_describe(error)}", file=sys.stderr)
        return 2
    finally:
        await http.aclose()
        await engine.dispose()


def _describe(error: Exception) -> str:
    if isinstance(error, AppError):
        return f"{error.code}: {error.message}"
    return str(error)


def main() -> None:
    raise SystemExit(asyncio.run(run()))


if __name__ == "__main__":
    main()
