"""The built-in providers and how they are wired to one shared ``ProviderHttp``."""

from booklib.providers.abstract import HttpProvider
from booklib.providers.amazon import AmazonProvider
from booklib.providers.dnb import DnbProvider
from booklib.providers.googlebooks import GoogleBooksProvider
from booklib.providers.hardcover import HardcoverProvider
from booklib.providers.http import ProviderHttp
from booklib.providers.isbndb import IsbndbProvider
from booklib.providers.openlibrary import OpenLibraryProvider
from booklib.providers.registry import ProviderRegistry

BUILTIN_PROVIDERS: tuple[type[HttpProvider], ...] = (
    OpenLibraryProvider,
    GoogleBooksProvider,
    HardcoverProvider,
    DnbProvider,
    IsbndbProvider,
    AmazonProvider,
)


def build_builtin_registry(http: ProviderHttp) -> ProviderRegistry:
    """A registry with every built-in provider (priorities: see each provider's default)."""
    registry = ProviderRegistry()
    for provider_class in BUILTIN_PROVIDERS:
        registry.register(provider_class(http))
    return registry
