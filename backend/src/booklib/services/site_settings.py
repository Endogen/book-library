"""Public application settings stored as individual ``app_settings`` rows."""

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.schemas.settings import SiteSettings, SiteSettingsUpdate, UiSettings
from booklib.services import app_settings

KEY_COLUMNS = "ui.columns"
KEY_VIEW = "ui.default_view"
KEY_CURRENCY = "currency"
KEY_LOCALE = "locale"
_KEYS = [KEY_COLUMNS, KEY_VIEW, KEY_CURRENCY, KEY_LOCALE]


async def get_site_settings(session: AsyncSession) -> SiteSettings:
    stored = await app_settings.get_values(session, _KEYS)
    defaults = SiteSettings()
    return SiteSettings(
        ui=UiSettings(
            columns=stored.get(KEY_COLUMNS, defaults.ui.columns),
            default_view=stored.get(KEY_VIEW, defaults.ui.default_view),
        ),
        currency=stored.get(KEY_CURRENCY, defaults.currency),
        locale=stored.get(KEY_LOCALE, defaults.locale),
    )


def _changes(update: SiteSettingsUpdate) -> dict[str, object]:
    ui = update.ui
    candidates = {
        KEY_COLUMNS: ui.columns if ui else None,
        KEY_VIEW: ui.default_view if ui else None,
        KEY_CURRENCY: update.currency,
        KEY_LOCALE: update.locale,
    }
    return {key: value for key, value in candidates.items() if value is not None}


async def update_site_settings(session: AsyncSession, update: SiteSettingsUpdate) -> SiteSettings:
    for key, value in _changes(update).items():
        await app_settings.set_value(session, key, value, commit=False)
    await session.commit()
    return await get_site_settings(session)
