# Work log

Short entry per work unit: what, why, how proven. Newest last.

## Backend core

### 1. Foundation + auth (backend)
- **What**: `booklib` package (src layout, hatch), pydantic-settings, async SQLAlchemy engine, app factory
  `booklib.main:create_app`, error envelope + handlers, `/health`, full ORM model + hand-written Alembic
  migration `0001` (enums, generated tsvector + GIN, partial-unique single default provider, price_history,
  images, book_files, provider/app settings, api_tokens), auth (cookie sessions, first-run setup, change
  password, login throttling).
- **Why**: everything else (books, files, providers, MCP) builds on this layer.
- **Deviation**: `pg_trgm` is NOT in the embedded `pgserver` wheel on Windows, so typo-tolerant search uses
  small SQL functions (`booklib_trigrams`, `booklib_trigram_containment`) + GIN on the trigram array, created
  by the migration. Same behaviour in dev, test and docker.
- **Proof**: `tests/test_foundation.py`, `tests/test_auth.py` against real embedded Postgres migrated with
  Alembic (subprocess), per-test TRUNCATE. Failing first: `ModuleNotFoundError: booklib.main`.
