from fastapi import APIRouter

from booklib.api.deps import AuthDep, ProviderRegistryDep, SessionDep
from booklib.schemas.providers import ProviderOut, ProviderUpdate
from booklib.services import providers

router = APIRouter(prefix="/providers", tags=["providers"])


@router.get("", response_model=list[ProviderOut])
async def list_providers(session: SessionDep, registry: ProviderRegistryDep) -> list[ProviderOut]:
    """Registered providers with their settings. Secret values are never returned."""
    return await providers.list_providers(session, registry)


@router.put("/{key}", response_model=ProviderOut, dependencies=[AuthDep])
async def update_provider(
    key: str, body: ProviderUpdate, session: SessionDep, registry: ProviderRegistryDep
) -> ProviderOut:
    return await providers.update_provider(session, registry, key, body)
