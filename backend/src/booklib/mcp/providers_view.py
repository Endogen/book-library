"""A compact view of the metadata providers (shared by ``list_providers`` and its resource)."""

from typing import Any

from booklib.mcp.runtime import McpRuntime
from booklib.schemas.providers import ProviderOut
from booklib.services import providers


def _view(provider: ProviderOut) -> dict[str, Any]:
    missing = [
        f.field
        for f in provider.config_schema
        if f.required and not (provider.has_secrets.get(f.field) or provider.config.get(f.field))
    ]
    return {
        "key": provider.key,
        "name": provider.name,
        "enabled": provider.enabled,
        "is_default": provider.is_default,
        "configured": provider.configured,
        "capabilities": [c.value for c in provider.capabilities],
        "missing_config": missing,
    }


async def provider_views(rt: McpRuntime) -> list[dict[str, Any]]:
    async with rt.session() as session:
        return [_view(p) for p in await providers.list_providers(session, rt.registry)]
