"""Dashboard routes: public read, authenticated write."""

import uuid

from fastapi import APIRouter, Depends

from booklib.api.caching import cache_per_viewer, no_store
from booklib.api.deps import AuthDep, SessionDep
from booklib.schemas.dashboards import DashboardInput, DashboardOrder, DashboardOut
from booklib.services.analytics import dashboards

router = APIRouter(prefix="/dashboards", tags=["dashboards"])
WRITE = [AuthDep, Depends(no_store)]


@router.get("", response_model=list[DashboardOut], dependencies=[Depends(cache_per_viewer)])
async def list_dashboards(session: SessionDep) -> list[DashboardOut]:
    """All dashboards in tab order (the five built-ins are created on first use)."""
    return await dashboards.list_dashboards(session)


@router.post("", response_model=DashboardOut, status_code=201, dependencies=WRITE)
async def create_dashboard(body: DashboardInput, session: SessionDep) -> DashboardOut:
    """Create a dashboard; every widget query is validated against the catalog."""
    return await dashboards.create_dashboard(session, body)


@router.put("/order", response_model=list[DashboardOut], dependencies=WRITE)
async def reorder_dashboards(body: DashboardOrder, session: SessionDep) -> list[DashboardOut]:
    """Set the tab order; dashboards not listed keep their relative order after the listed ones."""
    return await dashboards.reorder(session, body)


@router.post("/restore-defaults", response_model=list[DashboardOut], dependencies=WRITE)
async def restore_defaults(session: SessionDep) -> list[DashboardOut]:
    """Re-create deleted built-in dashboards; returns the ones that were re-created."""
    return await dashboards.restore_builtins(session)


@router.get(
    "/{dashboard_id}", response_model=DashboardOut, dependencies=[Depends(cache_per_viewer)]
)
async def get_dashboard(dashboard_id: uuid.UUID, session: SessionDep) -> DashboardOut:
    return await dashboards.get_dashboard(session, dashboard_id)


@router.put("/{dashboard_id}", response_model=DashboardOut, dependencies=WRITE)
async def update_dashboard(
    dashboard_id: uuid.UUID, body: DashboardInput, session: SessionDep
) -> DashboardOut:
    """Replace a dashboard (full body). The default stays default unless another is promoted."""
    return await dashboards.update_dashboard(session, dashboard_id, body)


@router.delete("/{dashboard_id}", status_code=204, dependencies=WRITE)
async def delete_dashboard(dashboard_id: uuid.UUID, session: SessionDep) -> None:
    await dashboards.delete_dashboard(session, dashboard_id)
