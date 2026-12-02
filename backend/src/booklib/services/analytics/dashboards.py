"""Dashboard use-cases: CRUD with catalog validation, ordering, idempotent built-in seeding."""

import uuid
from typing import Any

from sqlalchemy import func, select, text, update
from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError
from booklib.models.dashboard import Dashboard
from booklib.schemas.dashboards import DashboardInput, DashboardOrder, DashboardOut
from booklib.services import app_settings
from booklib.services.analytics import seeds
from booklib.services.analytics.issues import raise_if_any
from booklib.services.analytics.widget_check import check_dashboard

SEED_FLAG = "analytics.dashboards_seeded"
SEED_VERSION = 1
_SEED_LOCK = 7_301_042  # pg advisory lock key: only one request seeds


def _definition(data: DashboardInput) -> dict[str, Any]:
    dumped = data.model_dump(mode="json", by_alias=True)
    return {key: dumped[key] for key in ("global_filter", "date_range", "widgets")}


def to_out(row: Dashboard) -> DashboardOut:
    return DashboardOut(
        id=row.id,
        slug=row.slug,
        builtin=row.slug is not None,
        name=row.name,
        icon=row.icon,
        is_default=row.is_default,
        position=row.position,
        created_at=row.created_at,
        updated_at=row.updated_at,
        **row.definition,
    )


def validate(data: DashboardInput) -> None:
    """422 ``invalid_query`` listing every widget problem with its path and the valid keys."""
    raise_if_any(check_dashboard(data))


async def _next_position(session: AsyncSession) -> int:
    top = await session.scalar(select(func.max(Dashboard.position)))
    return 0 if top is None else top + 1


async def _clear_default(session: AsyncSession) -> None:
    await session.execute(update(Dashboard).where(Dashboard.is_default).values(is_default=False))


async def _insert_builtins(session: AsyncSession) -> int:
    existing = set((await session.scalars(select(Dashboard.slug))).all())
    has_default = await session.scalar(select(func.count()).where(Dashboard.is_default)) or 0
    position = await _next_position(session)
    added = 0
    for spec in seeds.builtin_dashboards():
        if spec["slug"] in existing:
            continue
        data = DashboardInput.model_validate({k: v for k, v in spec.items() if k != "slug"})
        validate(data)
        make_default = data.is_default and not has_default
        session.add(
            Dashboard(
                slug=spec["slug"],
                name=data.name,
                icon=data.icon,
                is_default=make_default,
                definition=_definition(data),
                position=position + added,
            )
        )
        has_default = has_default or make_default
        added += 1
    await session.flush()
    return added


async def ensure_seeded(session: AsyncSession) -> None:
    """Create the five built-in dashboards once (never resurrects ones the owner deleted)."""
    if await app_settings.get_value(session, SEED_FLAG):
        return
    await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": _SEED_LOCK})
    if await app_settings.get_value(session, SEED_FLAG):
        await session.rollback()
        return
    await _insert_builtins(session)
    await app_settings.set_value(session, SEED_FLAG, SEED_VERSION, commit=False)
    await session.commit()


async def restore_builtins(session: AsyncSession) -> list[DashboardOut]:
    """Re-create any built-in dashboard that was deleted; returns the dashboards re-created."""
    await ensure_seeded(session)
    before = set((await session.scalars(select(Dashboard.id))).all())
    await _insert_builtins(session)
    await session.commit()
    rows = (await session.scalars(select(Dashboard).order_by(Dashboard.position))).all()
    return [to_out(row) for row in rows if row.id not in before]


async def list_dashboards(session: AsyncSession) -> list[DashboardOut]:
    await ensure_seeded(session)
    rows = await session.scalars(
        select(Dashboard).order_by(Dashboard.position, Dashboard.created_at)
    )
    return [to_out(row) for row in rows]


async def _get(session: AsyncSession, dashboard_id: uuid.UUID) -> Dashboard:
    row = await session.get(Dashboard, dashboard_id)
    if row is None:
        raise NotFoundError("Dashboard not found", code="dashboard_not_found")
    return row


async def get_dashboard(session: AsyncSession, dashboard_id: uuid.UUID) -> DashboardOut:
    await ensure_seeded(session)
    return to_out(await _get(session, dashboard_id))


async def create_dashboard(session: AsyncSession, data: DashboardInput) -> DashboardOut:
    await ensure_seeded(session)
    validate(data)
    if data.is_default:
        await _clear_default(session)
    row = Dashboard(
        name=data.name,
        icon=data.icon,
        is_default=data.is_default,
        definition=_definition(data),
        position=await _next_position(session),
    )
    session.add(row)
    await session.commit()
    return to_out(row)


async def update_dashboard(
    session: AsyncSession, dashboard_id: uuid.UUID, data: DashboardInput
) -> DashboardOut:
    await ensure_seeded(session)
    row = await _get(session, dashboard_id)
    validate(data)
    if data.is_default and not row.is_default:
        await _clear_default(session)
    row.name, row.icon, row.definition = data.name, data.icon, _definition(data)
    row.is_default = row.is_default or data.is_default  # change it by promoting another one
    await session.commit()
    return to_out(row)


async def delete_dashboard(session: AsyncSession, dashboard_id: uuid.UUID) -> None:
    await ensure_seeded(session)
    row = await _get(session, dashboard_id)
    was_default = row.is_default
    await session.delete(row)
    await session.flush()
    if was_default:
        await _promote_first(session)
    await session.commit()


async def _promote_first(session: AsyncSession) -> None:
    first = await session.scalar(select(Dashboard).order_by(Dashboard.position).limit(1))
    if first is not None:
        first.is_default = True


async def reorder(session: AsyncSession, order: DashboardOrder) -> list[DashboardOut]:
    await ensure_seeded(session)
    rows = {row.id: row for row in await session.scalars(select(Dashboard))}
    unknown = [str(i) for i in order.ids if i not in rows]
    if unknown:
        raise NotFoundError(
            f"Unknown dashboard ids: {', '.join(unknown)}", code="dashboard_not_found"
        )
    listed = list(dict.fromkeys(order.ids))
    rest = sorted((r for i, r in rows.items() if i not in listed), key=lambda r: r.position)
    for position, row in enumerate([*(rows[i] for i in listed), *rest]):
        row.position = position
    await session.commit()
    return await list_dashboards(session)
