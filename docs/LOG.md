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

### 2. Books, search, facets, tokens, settings (backend)
- **What**: books CRUD with Pydantic normalisation (ISBN-10/13/UPC to EAN-13, tag/author cleaning), `GET /books`
  with every filter, sort and pagination, prefix full-text + typo-tolerant trigram search + barcode match,
  `/books/by-barcode`, `/facets`, API tokens (bearer auth, revocable), `/settings` (public GET, auth PUT).
- **Why**: the collection API every UI/agent builds on; filters live in `services/book_filters.py` so
  analytics can reuse them.
- **Proof**: `test_books_crud.py`, `test_books_list.py` (parametrised filters/sorts/search/typos, SQL-injection
  style queries), `test_tokens_settings.py`. Red first: 404s / import errors before the routers existed.

### 3. Images, covers, digital copies (backend)
- **What**: `POST /images`, `GET /images/{id}` (immutable cache, ETag/304, cached `?w=` thumbnails, EXIF + 1600px
  downscale, sha256 dedupe), cover upload / cover-from-url with an SSRF guard (every hop validated, connection
  pinned to the validated IP), spine colour derived from the cover, file upload/list/delete, `GET|HEAD /files/{id}`
  with Range/If-Range/ETag, TXT/MD `text_content`.
- **Why**: binary content must be cacheable and seekable (readers use Range) and safe (SSRF, content sniffing).
- **Proof**: `test_images.py`, `test_covers.py` (13 blocked-URL cases, DNS-rebind and redirect cases),
  `test_files.py` (206/416, suffix ranges, chunk-boundary ranges over 2 MB, HEAD, 304, invalid content).
  Manual: curl against `run_dev.py` for cover (ETag/304/thumbnail) and Range (206, `bytes */N` 416).

### 4. Providers registry, price history (backend)
- **What**: `providers/` protocol + `register()` with an empty default registry, `provider_settings` service and
  `GET /providers`, `PUT /providers/{key}` (secrets never returned, single default, enable rules);
  `price_history` service and `GET /books/{id}/price-history`; book detail shows the last 30 points.
- **Why**: lets the provider/lookup/live-price agent plug in without touching settings or schema code.
- **Proof**: `test_providers.py` (fake providers), `test_price_history.py`, route-protection meta test in
  `test_auth.py` (every non-public mutating route in OpenAPI must answer 401 anonymously).

### 5. Ops: seed, dev runner, Docker (backend)
- **What**: `scripts/seed_demo.py` (64 classic books, generated angular covers, 5 digital copies incl. valid
  PDF + 2 EPUBs, price histories, added-dates spread over ~3.5 years), `scripts/run_dev.py`, `scripts/dev_db.py`,
  `backend/Dockerfile`, `docker-compose.yml`, `.env.example`. `pgserver` moved to the dev dependency group.
- **Proof**: `test_seed_demo.py` runs the seed against the test DB through the service layer; `run_dev.py` boot
  verified manually (`/api/v1/books` returns 64 seeded books, `/api/docs` 200). Docker files not built here
  (no Docker on this machine).
- **Note**: contract drift handled in ARCHITECTURE.md section 10 (settings shape, `started_date`, trigram SQL,
  extra endpoints). The analytics contract change (`/analytics`, dashboards) was received mid-task; it targets
  the stats/frontend agents and was not implemented here beyond keeping `BookFilters`/`build_conditions` reusable.

### Import / export, CSV import, transfer CLI (backend)
- **What**: `.codex` archive (ZIP: manifest with per-entry sha256, `books.jsonl`, `images/<sha256>`, `files/<book>/<name>`,
  settings documents in whole exports) via `POST|GET /export` (streamed, deterministic, same format for whole and
  selection); `POST /import` (streaming reader, zip-slip / bomb / version / hash guards, strict per-record validation with
  line-numbered errors, dedupe by id / barcode / normalised title+author, `skip` and `update` (never null over value, newer
  `updated_at` wins), dry run, savepoint per book + commit per batch); `POST /import/csv` (+ template) with Goodreads and
  generic adapters; `python -m booklib.transfer export|import|import-csv`. Spec: `docs/EXPORT_FORMAT.md`.
- **Why**: backup/restore/migration must be one file, safe against hostile input, and re-runnable (import twice = same state).
- **Proof**: `test_export.py`, `test_import.py` (round trip incl. image/file bytes and price history, restored library
  re-exports byte-identical, non-empty library, idempotency, merge rules, crash + rerun), `test_import_safety.py`,
  `test_import_csv.py`, `test_transfer_settings.py` (no secret ever in the bytes), `test_transfer_cli.py` (incl. subprocess),
  `test_transfer_scale.py` (300 books + 36 MB of files: export peak < 12 MiB, import < 5x the largest file via tracemalloc).
  Manual smoke against `run_dev.py` recorded in the final report of this unit.

## Frontend foundation

### Design system, shell, data layer, collection page (frontend)
- **What**: Next 16 app in `frontend/` with the angular "paper / reading room" design system (tokens, Fraunces + Geist,
  radius <= 2px, chamfers, ribbons, ledger tables, texture), restyled shadcn primitives, `components/codex` primitives
  (BookCover, Spine, PaperCard, RatingStars, RarityBadge, Ribbon, SectionHeading, EmptyState, PageShell, StatTile, ChartCard),
  motion presets, app shell (top bar, bottom nav + FAB, debounced `?q=` search, view switcher, theme toggle, auth menu,
  Ctrl/Cmd-K palette, toasts, 404/error), typed API client + zod schemas for every contract resource + TanStack hooks,
  ONE filter <-> URL codec (plus FilterGroup bridge for analytics drill-downs), login page/dialog, `RequireAuth`, the `/`
  collection (server-rendered shell, filters, sort, chips, infinite loading, multi-select + bulk bar, pluggable view registry,
  `/?book=` preview and `@modal` intercepting route, `/books/[id]`). Analytics platform foundation: schemas, hooks
  (`useAnalyticsQuery` ...), 8-colour CVD-checked chart palette + sequential/diverging ramps, `ChartCard`, mock analytics engine.
- **Why**: later waves (views, detail/reader, add wizard, edit, analytics UI, settings, import/export) plug into one stable base
  instead of each inventing styling, fetching, filters and test fixtures.
- **Deviations**: page transition is enter-only CSS (the App Router unmounts the old page synchronously); `/analytics`, `/data`,
  `/settings`, `/add/*`, `/books/[id]/{read,edit}` are `PlannedPage` stubs; `FilterGroup` JSON keys are an assumption
  (`{op, children}`) until the analytics engine's OpenAPI exists; the collection does not send analytics-only filters because
  `/books` is strict about unknown params.
- **Proof**: Vitest (client, schemas, codec, group codec, selection, auth gate, search, views, book visuals, chart tokens,
  ChartCard, mock analytics engine); Playwright smoke on Desktop Chrome 1280 / iPad gen 7 (WebKit) / Pixel 7 (38 pass, 4 device-specific
  skips); `live-contract.test.ts` parses a real backend's books, facets, providers, settings and auth with the app's schemas
  (6 pass against `run_dev.py`, 64 seeded books); `next build` passes; screenshots reviewed at 360/768/1280 in light and dark.
