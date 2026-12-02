from fastapi import APIRouter

from booklib.api.deps import AuthDep, SessionDep
from booklib.schemas.settings import SiteSettings, SiteSettingsUpdate
from booklib.services import site_settings

router = APIRouter(prefix="/settings", tags=["settings"])


@router.get("", response_model=SiteSettings)
async def get_settings(session: SessionDep) -> SiteSettings:
    """Public subset of the application settings (UI defaults, currency, locale)."""
    return await site_settings.get_site_settings(session)


@router.put("", response_model=SiteSettings, dependencies=[AuthDep])
async def put_settings(body: SiteSettingsUpdate, session: SessionDep) -> SiteSettings:
    """Partial update; omitted fields keep their value."""
    return await site_settings.update_site_settings(session, body)
