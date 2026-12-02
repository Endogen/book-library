"""Settings that travel with a whole-collection export (never any secret)."""

import json
import uuid
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.exporting.format import DASHBOARDS, PROVIDER_SETTINGS, SETTINGS
from booklib.models import AppSetting, ProviderSetting
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.transfer import Strategy
from booklib.services import site_settings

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


def _provider_values(row: dict[str, Any], registry: ProviderRegistry) -> dict[str, Any]:
    key = str(row["key"])
    return {
        "enabled": bool(row.get("enabled", True)),
        "priority": int(row.get("priority", 100)),
        "config": _public_config(registry, key, dict(row.get("config") or {})),
    }


async def _can_be_default(session: AsyncSession, key: str) -> bool:
    current = await session.scalar(select(ProviderSetting.key).where(ProviderSetting.is_default))
    return current is None or current == key


async def _restore_provider(
    session: AsyncSession, row: dict[str, Any], registry: ProviderRegistry, strategy: Strategy
) -> bool:
    key = str(row["key"])
    values = _provider_values(row, registry)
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


async def restore_settings(
    session: AsyncSession, values: dict[str, Any], strategy: Strategy
) -> int:
    count = 0
    for key in PUBLIC_SETTING_KEYS:
        if key not in values:
            continue
        statement = insert(AppSetting).values(key=key, value=values[key])
        if strategy is Strategy.update:
            statement = statement.on_conflict_do_update(
                index_elements=["key"], set_={"value": values[key]}
            )
        else:
            statement = statement.on_conflict_do_nothing(index_elements=["key"])
        count += (await session.execute(statement)).rowcount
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
    """One row in its own savepoint: a clash with the slug / single-default rules skips it."""
    try:
        async with session.begin_nested():
            return (await session.execute(statement, {"row": json.dumps(row)})).rowcount
    except IntegrityError:
        return 0


async def restore_dashboards(
    session: AsyncSession, rows: list[dict[str, Any]], strategy: Strategy
) -> int:
    if not rows or not await dashboards_table_exists(session):
        return 0
    statement = text(_upsert_dashboard_sql(await _dashboard_columns(session), strategy))
    valid = [row for row in rows if isinstance(row.get("id"), str) and _is_uuid(row["id"])]
    return sum([await _restore_dashboard(session, statement, row) for row in valid])


def _is_uuid(value: str) -> bool:
    try:
        uuid.UUID(value)
    except ValueError:
        return False
    return True


def _dict_rows(document: Any) -> list[dict[str, Any]]:
    rows = document if isinstance(document, list) else []
    return [row for row in rows if isinstance(row, dict)]


async def import_documents(
    session: AsyncSession,
    reader: Any,
    registry: ProviderRegistry,
    strategy: Strategy,
    *,
    dry_run: bool,
) -> dict[str, int]:
    """Restore the side documents of a whole-collection archive; returns counts per document."""
    providers = [r for r in _dict_rows(reader.document(PROVIDER_SETTINGS)) if r.get("key")]
    values = reader.document(SETTINGS)
    values = values if isinstance(values, dict) else {}
    dashboards = _dict_rows(reader.document(DASHBOARDS))
    if dry_run:
        return {
            "provider_settings": len(providers),
            "settings": len(values),
            "dashboards": len(dashboards),
        }
    counts = {
        "provider_settings": await restore_providers(session, providers, registry, strategy),
        "settings": await restore_settings(session, values, strategy),
        "dashboards": await restore_dashboards(session, dashboards, strategy),
    }
    await session.commit()
    return counts
