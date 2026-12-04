"""Settings that travel with a whole-collection export (never any secret)."""

import json
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import DBAPIError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.db import execute_dml
from booklib.exporting.format import DASHBOARDS, PROVIDER_SETTINGS, SETTINGS
from booklib.models import AppSetting, ProviderSetting
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.dashboards import DashboardOut
from booklib.schemas.settings import SiteSettingsUpdate
from booklib.schemas.transfer import LineIssue, Strategy
from booklib.services import site_settings
from booklib.services.analytics.widget_check import check_dashboard

PUBLIC_SETTING_KEYS = (
    site_settings.KEY_COLUMNS,
    site_settings.KEY_VIEW,
    site_settings.KEY_CURRENCY,
    site_settings.KEY_LOCALE,
)


def _public_config(registry: ProviderRegistry, key: str, config: dict[str, Any]) -> dict[str, Any]:
    """Only fields the provider declares as non-secret; unknown providers keep no config."""
    provider = registry.get(key)
    allowed = {f.field for f in provider.config_schema if not f.secret} if provider else set()
    return {name: value for name, value in config.items() if name in allowed}


async def dump_providers(session: AsyncSession, registry: ProviderRegistry) -> list[dict[str, Any]]:
    rows = await session.scalars(select(ProviderSetting).order_by(ProviderSetting.key))
    return [
        {
            "key": row.key,
            "enabled": row.enabled,
            "is_default": row.is_default,
            "priority": row.priority,
            "config": _public_config(registry, row.key, row.config),
        }
        for row in rows
    ]


async def dump_settings(session: AsyncSession) -> dict[str, Any]:
    rows = await session.scalars(
        select(AppSetting).where(AppSetting.key.in_(PUBLIC_SETTING_KEYS)).order_by(AppSetting.key)
    )
    return {row.key: row.value for row in rows}


async def dashboards_table_exists(session: AsyncSession) -> bool:
    found = await session.scalar(text("SELECT to_regclass('public.dashboards') IS NOT NULL"))
    return bool(found)


async def dump_dashboards(session: AsyncSession) -> list[dict[str, Any]]:
    """Every column of every dashboard row (the table is owned by the analytics module)."""
    rows = await session.scalars(text("SELECT to_jsonb(d) FROM dashboards d ORDER BY d.id"))
    return [json.loads(row) if isinstance(row, str) else row for row in rows]


async def collect(session: AsyncSession, registry: ProviderRegistry) -> dict[str, Any]:
    """The JSON documents of a whole-collection export, keyed by archive entry name."""
    documents: dict[str, Any] = {
        "provider_settings.json": await dump_providers(session, registry),
        "settings.json": await dump_settings(session),
    }
    if await dashboards_table_exists(session):
        documents["dashboards.json"] = await dump_dashboards(session)
    return documents


# --- import ---------------------------------------------------------------------------------


def _provider_values(row: dict[str, Any], registry: ProviderRegistry) -> dict[str, Any] | None:
    """The restorable values of one provider row; None for a provider this build does not have
    or a malformed row (restoring must never store what the settings screen would not accept)."""
    key = str(row["key"])
    priority, enabled = row.get("priority", 100), row.get("enabled", True)
    if registry.get(key) is None or not isinstance(enabled, bool):
        return None
    if isinstance(priority, bool) or not isinstance(priority, int) or not 0 <= priority <= 10000:
        return None
    return {
        "enabled": enabled,
        "priority": priority,
        "config": _public_config(registry, key, _string_values(row.get("config"))),
    }


def _string_values(config: Any) -> dict[str, str]:
    """Provider config values are strings (``ProviderUpdate.config``); anything else is dropped."""
    items = config.items() if isinstance(config, dict) else ()
    return {name: value for name, value in items if isinstance(value, str)}


async def _can_be_default(session: AsyncSession, key: str) -> bool:
    current = await session.scalar(select(ProviderSetting.key).where(ProviderSetting.is_default))
    return current is None or current == key


async def _restore_provider(
    session: AsyncSession, row: dict[str, Any], registry: ProviderRegistry, strategy: Strategy
) -> bool:
    key = str(row["key"])
    values = _provider_values(row, registry)
    if values is None:
        return False
    existing = await session.get(ProviderSetting, key)
    if existing is not None and strategy is Strategy.skip:
        return False
    if existing is None:
        session.add(ProviderSetting(key=key, **values))
    else:
        existing.enabled, existing.priority = values["enabled"], values["priority"]
        existing.config = {**existing.config, **values["config"]}  # secrets stay untouched
    await session.flush()
    if row.get("is_default") and await _can_be_default(session, key):
        await session.execute(
            ProviderSetting.__table__.update()
            .where(ProviderSetting.key == key)
            .values(is_default=True)
        )
    return True


async def restore_providers(
    session: AsyncSession,
    rows: list[dict[str, Any]],
    registry: ProviderRegistry,
    strategy: Strategy,
) -> int:
    restored = [await _restore_provider(session, row, registry, strategy) for row in rows]
    return sum(restored)


_UI_FIELDS = {site_settings.KEY_COLUMNS: "columns", site_settings.KEY_VIEW: "default_view"}


def _clean_setting(key: str, value: Any) -> Any:
    """The value as the settings screen would store it, or None when it would not accept it
    (an invalid stored value would make ``GET /settings``, the public front page, fail)."""
    ui_field = _UI_FIELDS.get(key)
    payload = {"ui": {ui_field: value}} if ui_field else {key: value}
    try:
        update = SiteSettingsUpdate.model_validate(payload)
    except ValidationError:
        return None
    return getattr(update.ui, ui_field) if ui_field else getattr(update, key)


async def restore_settings(
    session: AsyncSession, values: dict[str, Any], strategy: Strategy
) -> int:
    count = 0
    for key in PUBLIC_SETTING_KEYS:
        value = _clean_setting(key, values.get(key))
        if value is None:
            continue
        statement = insert(AppSetting).values(key=key, value=value)
        if strategy is Strategy.update:
            statement = statement.on_conflict_do_update(
                index_elements=["key"], set_={"value": value}
            )
        else:
            statement = statement.on_conflict_do_nothing(index_elements=["key"])
        count += await execute_dml(session, statement)
    return count


async def _dashboard_columns(session: AsyncSession) -> list[str]:
    rows = await session.scalars(
        text(
            "SELECT column_name FROM information_schema.columns "
            "WHERE table_schema = 'public' AND table_name = 'dashboards' ORDER BY ordinal_position"
        )
    )
    return list(rows)


def _upsert_dashboard_sql(columns: list[str], strategy: Strategy) -> str:
    names = ", ".join(f'"{c}"' for c in columns)
    head = f"INSERT INTO dashboards ({names}) SELECT {names} FROM jsonb_populate_record(NULL::dashboards, CAST(:row AS jsonb))"  # noqa: E501
    if strategy is Strategy.skip:
        return head + " ON CONFLICT (id) DO NOTHING"
    assignments = ", ".join(f'"{c}" = EXCLUDED."{c}"' for c in columns if c != "id")
    newer = "dashboards.updated_at < EXCLUDED.updated_at" if "updated_at" in columns else "true"
    return f"{head} ON CONFLICT (id) DO UPDATE SET {assignments} WHERE {newer}"


async def _restore_dashboard(session: AsyncSession, statement: Any, row: dict[str, Any]) -> int:
    """One row in its own savepoint: a clash with the slug / single-default rules (or a column
    value Postgres refuses) skips it."""
    try:
        async with session.begin_nested():
            return await execute_dml(session, statement, {"row": json.dumps(row)})
    except DBAPIError:
        return 0


async def restore_dashboards(
    session: AsyncSession, rows: list[dict[str, Any]], strategy: Strategy
) -> int:
    """``rows`` are already checked by ``load_documents``."""
    if not rows or not await dashboards_table_exists(session):
        return 0
    statement = text(_upsert_dashboard_sql(await _dashboard_columns(session), strategy))
    return sum([await _restore_dashboard(session, statement, row) for row in rows])


DEFINITION_KEYS = ("global_filter", "date_range", "widgets")
META_KEYS = ("id", "slug", "name", "icon", "is_default", "position", "created_at", "updated_at")


def _checked_dashboard(row: dict[str, Any]) -> dict[str, Any]:
    """The row as the dashboards API would read it back (normalised definition), or raises
    ``ValueError`` saying why ``GET /dashboards`` could not show it."""
    definition = row.get("definition")
    if not isinstance(definition, dict):
        raise ValueError("definition: must be an object")
    unknown = sorted(set(definition) - set(DEFINITION_KEYS))
    if unknown:
        raise ValueError(f"definition: unknown keys {', '.join(unknown)}")
    meta = {"slug": None, "position": 0, **{key: row[key] for key in META_KEYS if key in row}}
    meta["builtin"] = meta["slug"] is not None
    try:
        out = DashboardOut.model_validate({**definition, **meta})
    except ValidationError as error:
        first = error.errors()[0]
        raise ValueError(f"{'.'.join(map(str, first['loc']))}: {first['msg']}") from error
    issues = check_dashboard(out)
    if issues:
        raise ValueError(f"{issues[0].path}: {issues[0].message}")
    dumped = out.model_dump(mode="json", by_alias=True)
    clean = {key: dumped[key] for key in ("slug", "name", "icon", "is_default", "position")}
    return {**row, **clean, "definition": {key: dumped[key] for key in DEFINITION_KEYS}}


def check_dashboards(rows: list[dict[str, Any]]) -> tuple[list[dict[str, Any]], list[LineIssue]]:
    """Split ``dashboards.json`` rows into restorable ones and a report of the refused ones (an
    invalid stored dashboard would make the public ``GET /dashboards`` fail)."""
    valid: list[dict[str, Any]] = []
    refused: list[LineIssue] = []
    for number, row in enumerate(rows, start=1):
        try:
            valid.append(_checked_dashboard(row))
        except ValueError as error:
            label = f"dashboard {number} ({str(row.get('name', ''))[:80]!r})"
            message = f"dashboards.json: {label} not restored: {error}"
            refused.append(LineIssue(line=0, message=message))
    return valid, refused


def _dict_rows(document: Any) -> list[dict[str, Any]]:
    rows = document if isinstance(document, list) else []
    return [row for row in rows if isinstance(row, dict)]


@dataclass(frozen=True)
class SideDocuments:
    """The parsed settings documents of an archive (structure not yet checked row by row)."""

    providers: list[dict[str, Any]]
    values: dict[str, Any]
    dashboards: list[dict[str, Any]]  # only the rows that passed ``check_dashboards``
    refused: list[LineIssue]  # dashboards that did not, for ``ImportResult.errors``


def load_documents(reader: Any) -> SideDocuments:
    """Read and parse the side documents. Raises ``InvalidArchive`` (422) when one is unreadable,
    so callers can do it before the first book is written; wrong-shaped content is ignored."""
    values = reader.document(SETTINGS)
    dashboards, refused = check_dashboards(_dict_rows(reader.document(DASHBOARDS)))
    return SideDocuments(
        providers=[r for r in _dict_rows(reader.document(PROVIDER_SETTINGS)) if r.get("key")],
        values=values if isinstance(values, dict) else {},
        dashboards=dashboards,
        refused=refused,
    )


async def import_documents(
    session: AsyncSession,
    documents: SideDocuments,
    registry: ProviderRegistry,
    strategy: Strategy,
    *,
    dry_run: bool,
) -> dict[str, int]:
    """Restore the side documents of a whole-collection archive; returns counts per document."""
    if dry_run:
        return {
            "provider_settings": len(documents.providers),
            "settings": len(documents.values),
            "dashboards": len(documents.dashboards),
        }
    counts = {
        "provider_settings": await restore_providers(
            session, documents.providers, registry, strategy
        ),
        "settings": await restore_settings(session, documents.values, strategy),
        "dashboards": await restore_dashboards(session, documents.dashboards, strategy),
    }
    await session.commit()
    return counts
