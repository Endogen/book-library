"""The backend the CI live-contract job talks to (embedded Postgres, migrations, demo seed).

    cd backend && uv run python ../scripts/ci_backend.py --port 8300 --pgdata /tmp/codex-ci-pg

Same as ``run_dev.py`` with two differences: the data directory is yours to choose (a throwaway
one), and the built-in providers are replaced by three deterministic stubs, so nothing needs
network access or API keys:

    contract-stub    answers a price query: 12.34 EUR, in stock
    contract-nodata  knows no book
    contract-broken  fails with a provider error

`frontend/src/lib/api/live-price-live-contract.test.ts` asserts exactly this when
BOOKLIB_LIVE_STUBBED=1. Admin password: BOOKLIB_ADMIN_PASSWORD, default ``codex-dev-password``.
"""

import argparse
import asyncio
import os
from collections.abc import Sequence
from decimal import Decimal
from pathlib import Path

import dev_db
import uvicorn
from run_dev import DEFAULT_PASSWORD, migrate
from seed_demo import seed

from booklib.main import create_app
from booklib.models.enums import Availability
from booklib.providers.base import Capability, ConfigField, PriceQuote, ProviderConfig
from booklib.providers.http import ProviderError
from booklib.providers.registry import ProviderRegistry
from booklib.schemas.candidate import BookCandidate

BROKEN_MESSAGE = "The contract stub is broken on purpose"


class StubProvider:
    """A provider with the price capability and no network; subclasses decide what it says."""

    key: str
    name: str
    default_priority = 10
    capabilities = frozenset({Capability.metadata, Capability.price})
    config_schema: Sequence[ConfigField] = ()

    async def lookup_barcode(self, code: str, config: ProviderConfig) -> BookCandidate | None:
        return None

    async def search_text(
        self, title: str, author: str | None, config: ProviderConfig
    ) -> list[BookCandidate]:
        return []

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        return None


class AnsweringStub(StubProvider):
    key, name = "contract-stub", "Contract stub"

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        return PriceQuote(
            price=Decimal("12.34"),
            currency="EUR",
            availability=Availability.in_stock,
            source=self.key,
            url="https://example.invalid/contract-stub",
        )


class NoDataStub(StubProvider):
    key, name = "contract-nodata", "Contract stub (no data)"


class BrokenStub(StubProvider):
    key, name = "contract-broken", "Contract stub (broken)"

    async def fetch_price(self, code: str, config: ProviderConfig) -> PriceQuote | None:
        raise ProviderError(BROKEN_MESSAGE)


def stub_registry() -> ProviderRegistry:
    registry = ProviderRegistry()
    for stub in (AnsweringStub(), NoDataStub(), BrokenStub()):
        registry.register(stub)
    return registry


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--pgdata", type=Path, required=True)
    parser.add_argument("--no-seed", action="store_true")
    args = parser.parse_args()

    dev_db.PGDATA = args.pgdata.resolve()
    _server, url = dev_db.start_database()
    migrate(url)
    if not args.no_seed:
        asyncio.run(seed(url))
    os.environ["BOOKLIB_DATABASE_URL"] = url
    os.environ.setdefault("BOOKLIB_ADMIN_PASSWORD", DEFAULT_PASSWORD)
    print(f"CI API on http://127.0.0.1:{args.port}/api/v1/health", flush=True)
    uvicorn.run(create_app(registry=stub_registry()), host="127.0.0.1", port=args.port)


if __name__ == "__main__":
    main()
