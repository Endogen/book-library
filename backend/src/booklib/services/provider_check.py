"""``POST /providers/{key}/test``: call a provider with a well-known ISBN and report plainly."""

from sqlalchemy.ext.asyncio import AsyncSession

from booklib.errors import NotFoundError
from booklib.providers.base import Provider, ProviderConfig
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.candidate import BookCandidate
from booklib.schemas.lookup import ProviderTestResult
from booklib.services.lookup import attempt
from booklib.services.providers import load_states

TEST_ISBN = "9780140449136"  # Dostoevsky, Crime and Punishment (Penguin Classics)


async def check_provider(
    session: AsyncSession, registry: ProviderRegistry, key: str, timeout_s: float
) -> ProviderTestResult:
    """Works before the provider is enabled, as long as its required settings are present."""
    state = next((s for s in await load_states(session, registry) if s.provider.key == key), None)
    if state is None:
        raise NotFoundError(f"Unknown provider '{key}'", code="provider_not_found")
    if not state.configured:
        missing = [
            f.label
            for f in state.provider.config_schema
            if f.required and not state.config.get(f.field)
        ]
        return ProviderTestResult(
            ok=False, message=f"Missing required settings: {', '.join(missing)}"
        )

    async def call(provider: Provider, config: ProviderConfig) -> BookCandidate | None:
        return await provider.lookup_barcode(TEST_ISBN, config)

    outcome = await attempt(state, call, timeout_s)
    if not outcome.ok:
        return ProviderTestResult(ok=False, message=outcome.error or "The provider failed")
    if outcome.value is None:
        return ProviderTestResult(
            ok=True, message=f"Connected, but the test book (ISBN {TEST_ISBN}) was not found"
        )
    return ProviderTestResult(ok=True, message=f"OK: found '{outcome.value.title}'")
