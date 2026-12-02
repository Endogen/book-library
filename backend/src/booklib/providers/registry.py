"""Process-wide provider registry with a ``register()`` plug-in API.

    from booklib.providers.registry import register
    register(OpenLibraryProvider())

Registration order is the tie-breaker when priorities are equal.
"""

from booklib.providers.base import Provider


class ProviderRegistry:
    def __init__(self) -> None:
        self._providers: dict[str, Provider] = {}

    def register(self, provider: Provider, *, replace: bool = False) -> None:
        if provider.key in self._providers and not replace:
            raise ValueError(f"Provider '{provider.key}' is already registered")
        self._providers[provider.key] = provider

    def get(self, key: str) -> Provider | None:
        return self._providers.get(key)

    def all(self) -> list[Provider]:
        return list(self._providers.values())


default_registry = ProviderRegistry()


def register(provider: Provider, *, replace: bool = False) -> None:
    default_registry.register(provider, replace=replace)
