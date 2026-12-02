# Codex — Personal Book Library: Architecture & Contract

This document is the single source of truth every agent builds against. If you must deviate, change this file in the same commit and say why.

## 0. Product summary
Single-owner library website. **Public read** (front page shows the collection, no login). **Login only for writes** (create/edit/delete/import/upload/settings). One admin password, configured through env `BOOKLIB_ADMIN_PASSWORD`. No multi-user.

Name of the product: **Codex**.

## 1. Stack
| Layer | Choice |
|---|---|
| Frontend | Next.js (latest, App Router, React 19, TypeScript strict), Tailwind v4, shadcn/ui, Framer Motion (`motion`), Recharts (stats), `@zxing/browser` (barcode), `tesseract.js` (photo OCR, in-browser), `epubjs` + `pdfjs-dist` (reader), `next-themes` |
| Backend | Python 3.12 (pinned: embedded Postgres wheels stop at cp312), FastAPI, SQLAlchemy 2 (async) + asyncpg, Alembic, Pydantic v2, httpx, `uv` |
| MCP | official `mcp` Python SDK (FastMCP), mounted into the FastAPI app at `/mcp` (streamable HTTP) + `python -m booklib.mcp_stdio` for stdio |
| DB | PostgreSQL 16. Dev/test: `pgserver` (embedded real Postgres). Prod: `docker-compose.yml` with `postgres:16`. |
| Tests | Backend: pytest + pytest-asyncio + httpx ASGI client against a real Postgres. Frontend: Vitest + Testing Library, Playwright e2e. |

Repo layout:
```
book-library/
  docs/ARCHITECTURE.md
  backend/                 # uv project, package `booklib`
    src/booklib/{api,services,providers,models,mcp,exporting,...}
    tests/
  frontend/                # Next.js app
    src/{app,components,features,lib}
  docker-compose.yml  .env.example  README.md  scripts/
```
Browser talks only to Next.js origin. `next.config` rewrites `/api/:path*` and `/mcp/:path*` to the backend (`BOOKLIB_BACKEND_URL`, default `http://127.0.0.1:8000`). Cookies therefore work same-origin.

**Accepted risk (decided by owner, 2026-12-02):** `epubjs` pulls in `@xmldom/xmldom` with known advisories (XML injection / ReDoS). Kept because the owner is the sole uploader. Revisit (own EPUB parser on JSZip + DOMParser) before ever allowing untrusted uploads.

## 2. Engineering rules (ub-mode adapted)
1. Make it work → make it right → practice. **TDD**: failing test first, see it fail for the right reason.
2. Test behaviour through public interfaces (HTTP API, rendered UI), not internals.
3. Small functions. Backend gate: `ruff` with `C901` max-complexity 8; no duplicated blocks. Frontend gate: ESLint `complexity` ≤ 10, `tsc --noEmit` clean, no `any`, no silencing the compiler.
4. Boundary discipline: validate at the edge (Pydantic / zod), trust inside. Business logic in pure functions in `services/`.
5. Operations idempotent (import twice = same state).
6. One decision, one place. Subtract before you add.
7. Keep a short `docs/LOG.md` entry per work unit: what, why, how proven.

## 3. Domain model (PostgreSQL)
All ids are UUIDv4 (`uuid`). Timestamps `timestamptz`. Money `numeric(12,2)` + ISO currency code.

**books**
- General: `title` (req), `subtitle`, `authors text[]`, `barcode` (ISBN-13/EAN, normalised digits, unique when not null), `isbn10`, `publisher`, `published_date` (text, "YYYY" / "YYYY-MM" / "YYYY-MM-DD"), `language` (ISO 639-1), `page_count`, `summary`, `series_name`, `series_index numeric`, `edition`, `binding` (enum: hardcover, paperback, ebook, audiobook, other), `rarity` (enum: common, uncommon, rare, very_rare, legendary), `rating numeric(2,1)` 0–5 (personal), `cover_image_id`, `spine_image_id`, `spine_color` (hex, derived from cover if absent), `dimensions` jsonb `{height_mm,width_mm,thickness_mm}` (drives shelf rendering).
- Collector: `tags text[]`, `categories text[]`, `condition` (enum: mint, near_mint, very_good, good, fair, poor), `buy_price`, `buy_currency`, `buy_date`, `bought_at` (shop, text), `is_signed bool`, `is_first_edition bool`, `read_status` (unread, reading, read, abandoned), `started_date`, `read_date`, `location` (physical shelf), `lent_to`, `notes`.
- Live: `live_price`, `live_currency`, `live_availability` (in_stock, out_of_stock, unknown, preorder, used_only), `live_source`, `live_url`, `live_checked_at`. History in **price_history**(`id, book_id, price, currency, availability, source, checked_at`).
- Meta: `metadata_source` (provider key it was imported from), `created_at`, `updated_at`.
- `search_vector tsvector` generated from title, subtitle, authors, summary, tags, categories + GIN index; typo-tolerant search via a GIN index on a trigram array of `title + authors` (SQL functions `booklib_trigrams` / `booklib_trigram_containment`, created by migration 0001; **deviation:** `pg_trgm` itself is not shipped in the embedded `pgserver` wheel on Windows, so the same behaviour is implemented in plain SQL and works identically in dev, test and docker). Also generated: `published_year int` (from `published_date`).

**images**(`id, sha256 unique, mime, width, height, data bytea, created_at`) — covers, spines, user photos. Dedup by sha256. Served at `GET /api/v1/images/{id}` with immutable cache headers + ETag. Downscale/convert on upload (max 1600px, keep original mime; Pillow).

**book_files**(`id, book_id, kind, filename, mime, size_bytes, sha256, data bytea, text_content text null, created_at`) — digital copies. `kind`: `epub|pdf|txt|md|html|cbz|other`. TXT/MD also stored in `text_content`. Streamed at `GET /api/v1/files/{id}` with HTTP range support.

**provider_settings**(`key pk, enabled bool, is_default bool, priority int, config jsonb`) — exactly one default (enforced by partial unique index). Secrets (API keys) are stored in `config` and **never returned** by the API (only `has_<field>: true`).

**app_settings**(`key pk, value jsonb`) — keys: `admin_password_hash`, `ui.columns` (default list columns), `ui.default_view`, `currency`, `locale`.

**api_tokens**(`id, name, token_hash, created_at, last_used_at, revoked_at`) — bearer tokens for agents/MCP, created in Settings, plaintext shown once.

## 4. Auth
- `POST /api/v1/auth/login {password}` → sets `HttpOnly; SameSite=Lax` cookie `codex_session` (signed, 30 days) → `{authenticated:true}`.
- `POST /api/v1/auth/logout`, `GET /api/v1/auth/me` → `{authenticated: bool}`.
- Mutating routes require cookie **or** `Authorization: Bearer <api token>`. Read routes are public. Brute-force protection: per-IP delay/limit on login.
- First run: if no password hash and env set → hash env value into app_settings. If neither, `/auth/me` returns `{authenticated:false, setup_required:true}` and `POST /auth/setup` sets it once.

## 5. REST API (`/api/v1`, JSON, OpenAPI at `/api/docs`)
Errors: `{ "error": { "code": "snake_case", "message": "...", "details": {...}? } }` with proper HTTP status. List endpoints: `{ items: [...], total, limit, offset }`.

**Books**
- `GET /books` — query: `q` (full-text + fuzzy), `author`, `tag`, `category`, `rarity`, `condition`, `read_status`, `binding`, `language`, `has_file`, `signed`, `first_edition`, `rating_min`, `pages_min/max`, `year_min/max`, `price_min/max`, `sort` (`title|author|added|published|rating|pages|price|rarity`, prefix `-` for desc), `limit` (≤200), `offset`. Returns `BookSummary` (id, title, subtitle, authors, barcode, cover_image_id, spine_color, spine_image_id, dimensions, page_count, rating, rarity, tags, categories, read_status, has_file, published_date, binding).
- `GET /books/{id}` → full `Book` (+ `files: BookFileMeta[]`, `price_history` last 30).
- `POST /books` (auth) → create. Body = book fields (all but `title` optional) + optional `cover_image_id`.
- `PATCH /books/{id}` (auth), `DELETE /books/{id}` (auth).
- `GET /books/by-barcode/{barcode}` → book in collection or 404 (used to warn on duplicates).
- `POST /books/{id}/cover` (auth, multipart `file`) and `POST /books/{id}/cover-from-url {url}`.
- `POST /books/{id}/files` (auth, multipart; `kind` inferred), `DELETE /files/{file_id}` (auth), `GET /files/{file_id}` (public, range), `GET /books/{id}/files`.
- `POST /books/{id}/live/refresh` (auth) → queries enabled providers for price/availability, stores history, returns updated live block. `GET /books/{id}/price-history`.
- `GET /facets` → distinct tags, categories, authors, languages, publishers with counts (powers filter UIs & autocomplete).
- `POST /images` (auth, multipart) → `{id, width, height}` (for wizard before the book exists).

**Providers / lookup**
- `GET /providers` → `[{key, name, enabled, is_default, priority, configured, capabilities:[metadata, cover, price, search_by_text], config_schema:[{field,label,secret,required}], has_secrets:{field:bool}}]`.
- `PUT /providers/{key}` (auth) `{enabled?, is_default?, priority?, config?}`.
- `POST /providers/{key}/test` (auth) → `{ok, message}`.
- `GET /lookup/barcode/{code}?provider=<key|all>` (**auth**: cookie or bearer token, because it spends the owner's provider quota) → `{code, normalised_code, results: [{provider, ok, error?, candidate: BookCandidate|null}], default_provider, duplicate_book_id|null}`. `provider` omitted → default provider only (falls back to next enabled provider by priority if default has no hit). `provider=all` → every enabled provider in parallel (per-provider timeout 8 s, failures isolated).
- `GET /lookup/text?title=&author=&provider=` (**auth**, like the barcode lookup) → `{results:[{provider, candidates: BookCandidate[]}]}` (photo flow).
- `BookCandidate` = book fields subset + `cover_url`, `provider`, `provider_url`, `confidence 0..1`.
- `POST /lookup/candidate/import` (auth) `{candidate, extra?}` → downloads cover into `images`, creates book, returns it.
Built-in providers (keys): `openlibrary` (default, keyless), `googlebooks` (keyless; optional key), `isbndb` (key), `amazon` (PA-API v5: access key, secret key, partner tag, marketplace), `hardcover` (token, GraphQL), `dnb` (SRU, keyless). All implement one `Provider` protocol (`lookup_barcode`, `search_text`, `fetch_price`) with fixture-backed tests (no live network in tests).

**Analytics platform** (`/analytics/...`) — the library is treated as a dataset with a small **semantic layer** (measures + dimensions), not a fixed list of stats. Everything — built-in dashboards, the explorer, MCP — runs on one query engine (`services/analytics/`), so a new measure/dimension is added in ONE place.
- `GET /analytics/catalog` → self-describing semantic layer: `measures:[{key,label,description,unit,format,requires?}]` (e.g. `books`, `pages`, `authors_distinct`, `avg_rating`, `avg_pages`, `spent`, `live_value`, `value_delta`, `value_delta_pct`, `avg_price`, `read_pct`, `files`, `pages_read`, `completion_rate`) and `dimensions:[{key,label,type: categorical|numeric|temporal|multi_value, buckets?}]` (e.g. `author`, `category`, `tag`, `series`, `publisher`, `language`, `binding`, `rarity`, `condition`, `read_status`, `rating`, `pages` (bucketed), `price` (bucketed), `published_year`, `published_decade`, `added_at`, `bought_at`, `started_at`, `finished_at`, `location`, `signed`, `first_edition`, `has_cover`, `has_file`, `has_barcode`). Multi-value dimensions (tag, category, author) fan out correctly.
- `POST /analytics/query` body `{measures:[key], dimensions:[key], filter: FilterGroup, time_grain?: day|week|month|quarter|year, date_range?: {from,to}|preset (last_30d,ytd,last_12m,all), sort?:[{by,dir}], limit?, compare?: previous_period|previous_year, bucket_overrides?}` → `{columns:[...], rows:[...], totals, comparison?: {rows,totals,delta}, meta:{row_count, truncated, sql_ms}}`. `FilterGroup` = nested AND/OR tree of `{field, op: eq|neq|in|nin|gt|gte|lt|lte|between|contains|is_null|not_null, value}`. Validated strictly; unknown keys → 422 with the valid keys listed (agent-friendly).
- `POST /analytics/books` — same `filter` → matching `BookSummary` rows (**drill-down**: click any chart mark → this list).
- `GET /analytics/insights` → automatically generated, ranked, plain-language insights with the numbers and a drill-down filter each (e.g. "62 % of your books are Fiction", "Collection value is up 8.4 % since purchase", "You add most books in November", "14 books lack a barcode", "Pratchett is your most-collected author (11)", reading pace, unread backlog = N years at current pace, series with missing volumes).
- `GET /analytics/health` → **data-quality report** (missing cover / barcode / page count / summary / price, probable duplicates, inconsistent author spellings, books without category) each with counts + drill-down filter.
- `GET /analytics/goals`, `PUT /analytics/goals` (auth) → yearly reading/buying goals and progress.
- **Dashboards**: `GET /dashboards`, `GET /dashboards/{id}`, `POST/PUT/DELETE /dashboards` (auth). A dashboard = `{id,name,icon,is_default,global_filter,date_range,widgets:[{id,type: kpi|bar|column|line|area|pie|donut|treemap|scatter|heatmap|histogram|radar|table|pivot|leaderboard|insight|text, title, query:{…as above}, viz:{…options}, layout:{x,y,w,h}}]}`. Built-in, editable seed dashboards: **Overview**, **Reading**, **Collecting & Value**, **Authors & Series**, **Library Health**. Table `dashboards(id,name,definition jsonb,position,created_at,updated_at)`.
- Time facts: books have `started_date` and `read_date` (reading), `buy_date` (the DB column; analytics dimension `bought_at`), `created_at`, and `price_history`, enabling reading-pace, acquisition and value timelines.
- Legacy convenience routes are thin wrappers over the engine: `GET /stats/overview`, `/stats/top`, `/stats/distribution` (kept for simple clients).

**Import / export**
- `POST /export` (public read? **no — auth**) body `{ids?: uuid[], include_files: bool=true, include_images: bool=true}` → single file download `codex-export-<date>.codex` (see §6). `GET /export?ids=a,b` convenience for small selections.
- `POST /import` (auth, multipart `file`, `dry_run=false|true`, `strategy=skip|update`, `include_settings=false|true`) → `{imported, skipped, updated, conflicts:[{title, reason, existing_id}], errors:[{line, message}], warnings:[{line, message}], dry_run, items_preview?, settings_imported?}`. Dedupe key: preserved id, barcode if present, else exact (normalised title + first author). Idempotent. Details: `docs/EXPORT_FORMAT.md`.
- `POST /import/csv` (auth, multipart `file`, `dry_run`, `strategy`, `source=auto|goodreads|generic`, `mapping?` JSON) → same result shape; `GET /import/csv/template` (public) → CSV download. CLI: `python -m booklib.transfer export|import|import-csv`.

**Settings / tokens**: `GET/PUT /settings` (auth to PUT), `GET/POST/DELETE /tokens` (auth), `POST /auth/change-password`.
**Health**: `GET /health` → `{status, db}`.

## 6. Export format (`.codex`)
One ZIP container (stored/deflate), identical for whole-collection and selection exports:
```
manifest.json        {format:"codex-library", version:1, exported_at, generator, scope, counts:{books,images,files}, include_files, include_images, entries:{name:{sha256,size}}}  (written last)
books.jsonl          one Book JSON per line (full fields, ids preserved, cover/spine as image refs "images/<sha256>", price_history, files[])
images/<sha256>.<ext>
files/<book_id>/<filename>   (digital copies; omitted if include_files=false)
provider_settings.json, settings.json, dashboards.json (only in full export; secrets excluded; dashboards only if the table exists)
```
Importer rejects unknown major version, tolerates unknown fields, validates every record, and streams (does not load whole archive in RAM). **The exact specification (field table, example, limits, merge rules) is `docs/EXPORT_FORMAT.md`.**

## 7. MCP server (`/mcp`, FastMCP) & agent design
Auth: `Authorization: Bearer <api token>` (writes need token; reads allowed without when the web is public — configurable `BOOKLIB_MCP_REQUIRE_TOKEN`, default true).
Tools (verb_noun, flat typed args, rich docstrings, return compact JSON + human-readable `summary` string, helpful error messages that tell the agent what to do next):
`search_books`, `get_book`, `add_book` (manual fields), `add_book_by_barcode` (lookup + create, `provider` optional, returns candidates when ambiguous instead of guessing), `lookup_barcode`, `lookup_text`, `update_book`, `delete_book` (requires `confirm=true`), `add_tags`, `remove_tags`, `set_reading_status`, `rate_book`, `refresh_live_price`, `list_providers`, `collection_stats` (topic param), `top_books`, `list_facets`, `export_collection` (returns base64 or a short-lived download URL), `find_duplicates`.
Resources: `codex://collection/summary`, `codex://book/{id}`. Prompts: `catalogue_new_book`, `reading_recommendations`.
Everything calls the same `services/` layer as REST — no duplicated logic.

## 8. Frontend: routes (all shareable URLs)
| URL | Purpose |
|---|---|
| `/` | Collection. View + filters in query string: `?view=shelf|library|list&q=&tag=&sort=…`. Last view remembered. |
| `/?book=<id>` and `/books/[id]` (intercepting modal) | **Preview**: cover + base info + actions (open, read, edit). |
| `/books/[id]` (hard navigation / full page) | **Detail view**: immersive single-book page, sections by relevance (general, collector, live, files). |
| `/books/[id]/read` | Online reader (opened-book look). |
| `/books/[id]/edit` | Edit (auth). |
| `/add` | Add wizard entry: choose *Scan/enter barcode* · *Photo of cover* · *Manual*. `/add/barcode`, `/add/photo`, `/add/manual`. |
| `/analytics` | **Analytics platform** (see §8b). `/analytics/[dashboardId]`, `/analytics/explore` (explorer, full state in the URL), `/analytics/health`. `/stats` redirects here. |
| `/settings` | Providers (default, enable, keys, test), columns, tokens, password, appearance. |
| `/data` | Import / export (whole or selected). |
| `/login` | Login (also available as dialog). |
Selection mode on the collection → bulk export / tag / delete.

**Visualisations** (switcher in the top bar, ⌘/Ctrl-K palette also switches):
- **List**: table (TanStack Table) with configurable/reorderable/resizable columns, sortable, persisted via `/settings`.
- **Shelf**: books shown as **spines** on wooden shelves, slight CSS-3D perspective; spine width from `thickness_mm`/page_count, height from `height_mm`; spine image or generated typographic spine from `spine_color`; hover pulls the book forward and tilts it (rotateY), neighbours nudge aside; click pulls it out to the preview.
- **Library** (Steam style): cover grid with hover lift/tilt/glare, rating + progress badges, optional grouping (by author/category/series/reading state) as horizontal rails.
- Virtualised for ≥1000 books; skeletons while loading; `prefers-reduced-motion` respected.

**Design language** — books are angular: **square corners (radius ≤ 2px), hairline rules, chamfered/folded corners via clip-path, ribbon bookmarks, ledger-style tables, cloth & paper texture (subtle SVG noise)**. Palette tokens as CSS variables with light ("paper") and dark ("reading room at night") themes: ink `#1b1612`, parchment `#f4ecdc`, oxblood `#6e1f2a`, forest `#1f3a2e`, brass `#b08d3c`, navy `#1c2a44`. Type: display serif (Fraunces or Newsreader, via `next/font`), UI sans (Geist/Inter), mono for barcodes/ISBN. Motion: spring-based, 150–400 ms, shared-element transition cover → preview → detail (`layoutId`), page-turn in reader.

**§8b Analytics UI** — feel of a BI product (Looker/Metabase/Amplitude) with the library's paper-and-ink styling:
- **Dashboards**: tabbed seed dashboards + user-created; drag/resize grid (edit mode), widget types per §5, KPI tiles with sparkline and delta vs previous period, global filter bar + date-range picker + compare toggle applying to all widgets, **cross-filtering** (click a bar/slice → filters every widget; chips to clear), **drill-down** (click mark → side sheet with matching books, link to collection `/?…`), full-screen widget, per-widget export (PNG, CSV), dashboard fullscreen "wall" mode. Shareable URL state.
- **Explorer**: point-and-click query builder (measures, group-by, split-by, filters via nested rule builder, time grain, sort, limit), instant chart with chart-type switcher (bar, column, stacked, line, area, donut, treemap, scatter, heatmap, histogram, radar, table, pivot) chosen smartly by data shape, raw-data table tab, "save to dashboard", URL = full query.
- **Insights feed** (ranked cards, each clickable into drill-down) and **Health** page (data quality with one-click "fix list" into the collection filtered view).
- **Goals** (reading/buying goal rings), **Compare** (two periods or two filtered cohorts side by side), **Command palette** integration (“show pages by decade”).
- Charts: Recharts + hand-built SVG where better (heatmap calendar of reading/acquisition, treemap, radar); consistent categorical palette derived from the brand tokens, colour-blind safe, dark-mode safe; accessible (data-table fallback, keyboard focus, aria-labels); animated enter, skeletons, empty states; fast (debounced, cached by query hash with TanStack Query).
- MCP exposes the same engine (`analytics_catalog`, `analytics_query`, `get_insights`, `get_data_quality_report`).

**Reader**: two-page open-book spread on desktop (single page on mobile), 3D page-curl turn animation, cover-opening intro animation, EPUB (epubjs), PDF (pdfjs), TXT/MD (own paginator); remembers position per book (localStorage + server-side `reading_progress` — optional), font size/theme controls, keyboard + swipe.

**Mobile-first add flow** (logged in; FAB “+” on every page on touch devices): bottom sheet → *Scan barcode* (camera live ZXing; torch toggle; falls back to manual entry), *Photo of cover* (camera capture → tesseract.js OCR → guessed title/author editable → `/lookup/text`), *Manual* (all fields + take cover photo). Scan wizard result screen: default provider result pre-selected, chips to compare **every other provider's result** side by side and cherry-pick fields; duplicate warning if barcode already owned.

## 9. Quality bar
- Responsive: verified at 360, 768, 1280, 1920 widths; touch targets ≥ 44px; safe-area insets; no horizontal scroll.
- a11y: keyboard navigable, focus rings, ARIA for dialogs/tabs, contrast AA, reduced motion.
- Performance: image `Cache-Control: immutable`, thumbnails (`?w=` param on image route, cached), list virtualisation, SSR for first paint of `/`.
- Security: argon2/bcrypt hash, secrets never in API responses, upload size limits (`BOOKLIB_MAX_UPLOAD_MB`, default 200), content-type sniffing, SSRF guard on `cover-from-url` (block private IPs).
- Seed script `scripts/seed_demo.py` creating ~60 demo books with covers for visual review.

## 10. Backend as built (contract details & deviations)
Source of truth is the OpenAPI at `/api/docs`; this section records decisions the sections above leave open.

**Layout / extension points** (`backend/src/booklib`): `models/` (ORM) · `schemas/` (Pydantic) · `services/` (business logic, no FastAPI imports, commit their own writes; MCP reuses them) · `api/` (thin routers; add yours to `api/router.py`) · `providers/` (`base.Provider` protocol + `registry.register()`). Reusable building blocks: `services.book_filters.build_conditions(BookFilters)` (same filter semantics for `/books` and analytics), `schemas.book_filters.BookFilters`, `services.providers.enabled_providers / default_provider_key / get_runtime_config` (secrets stay server-side), `services.remote_fetch.RemoteFetcher` (SSRF-safe downloads, also for candidate covers), `services.price_history.record_price` (also refreshes the book's live block), `services.images.store_image`, `services.files.add_file`, `services.isbn`. App state: `app.state.{settings, session_factory, provider_registry, remote_fetcher, thumbnail_cache, auth}`; `create_app(settings, registry)`.

**Errors**: envelope per §5; 422 bodies carry `details.errors:[{loc,message,type}]`. Codes in use: `validation_error, not_found, method_not_allowed, unauthorized, forbidden, invalid_credentials, invalid_current_password, setup_required, already_configured, too_many_attempts (429 + Retry-After), book_not_found, barcode_exists (409, details.book_id), invalid_barcode, image_not_found, unsupported_image, url_not_allowed, fetch_failed (502), payload_too_large (413), file_not_found, invalid_file, no_text_content, range_not_satisfiable (416), token_not_found, provider_not_found, unknown_config_field, provider_not_configured, default_required, internal_error`. Request bodies and `/books` query strings are strict: unknown fields/params are 422.

**Auth**: cookie `codex_session` payload is a fingerprint of the current password hash, so changing the password invalidates other sessions. Without `BOOKLIB_SECRET_KEY` a secret is generated once and stored in `app_settings.session_secret`. Extra env: `BOOKLIB_COOKIE_SECURE`, `BOOKLIB_TRUST_PROXY` (use `X-Forwarded-For` for login throttling), `BOOKLIB_SESSION_DAYS`, `BOOKLIB_LOGIN_MAX_ATTEMPTS/WINDOW_S/FAIL_DELAY_S`, `BOOKLIB_PASSWORD_TIME_COST/MEMORY_KIB`, `BOOKLIB_THUMBNAIL_CACHE_MB`. Blank env values count as unset. Min password length 8. `DELETE /tokens/{id}` revokes (204); `GET /tokens` lists live tokens only.

**Books**: `GET /books` repeated `author|tag|category` = ALL must match; repeated `rarity|condition|read_status|binding|language` = ANY. `sort` also accepts `relevance` (default when `q` is set); NULLs sort last in both directions. `q` ORs prefix full-text, typo-tolerant trigram containment (>= 4 chars) and exact barcode. `barcode` input accepts ISBN-10/13, EAN-13, UPC-A (hyphens/spaces ok) and is stored as EAN-13; `isbn10` and `barcode` derive each other. `spine_color` follows the cover's dominant colour until set by hand. Images >1600px are downscaled, EXIF-rotated, re-encoded; GIF is re-encoded as PNG only when rewritten. Identical image/file uploads dedupe (file re-upload returns 200 with the existing record).

**Files**: `GET|HEAD /files/{id}` (Range 206/416, ETag/304, `If-Range`, `?download=true`; served with `Content-Security-Policy: sandbox` + `nosniff`), plus `GET /files/{id}/text` (extracted text of TXT/MD). Kind is verified against content (PDF magic, EPUB `mimetype`, text must not contain NUL).

**Settings**: `GET/PUT /settings` use a nested shape `{ui:{columns,default_view}, currency, locale}` (stored as the flat `app_settings` keys `ui.columns`, ...). PUT is a partial merge; `default_view` is `shelf|library|list`.

**Providers**: `GET /providers` is public and ordered by priority. Extra field `config` echoes non-secret values only; `has_secrets` covers secret fields. `PUT /providers/{key}`: config values merge (null/blank clears); a provider with missing required fields cannot be enabled; `is_default:true` auto-enables and demotes the previous default; the default cannot be un-defaulted or disabled directly (choose another default first). Until one is chosen explicitly, the first active provider by priority is the implicit default.

**Metadata providers, lookup, live prices** (`providers/*`, `services/lookup.py`, `services/live_prices.py`, `api/lookup.py`):
- *Wiring*: `create_app()` builds one shared `ProviderHttp` and registers the six built-ins (`providers/builtin.build_builtin_registry`) into a per-app registry (the global `default_registry` stays empty; tests inject their own via `app.state.provider_registry` / `app.state.provider_http`). Priorities: openlibrary 10, googlebooks 20, hardcover 30, dnb 40, isbndb 50, amazon 60. Keyless and enabled out of the box: openlibrary (implicit default), googlebooks, dnb; keyed ones need their required fields before they can be enabled.
- *Protocol extension* (`providers/base.py`): `BookCandidate` now declares the book-field subset explicitly (`subtitle, barcode, isbn10, publisher, published_date, language, page_count, summary, categories, binding, series_name`) plus `cover_url, provider_url, confidence`, optional `list_price + currency`, `availability`, `community_rating(+_count)` (Hardcover) and `field_sources` (only set by the merge). Helper `secret_values(schema, config)` for redaction. Concrete providers derive from `providers/abstract.HttpProvider`; all HTTP goes through `providers/http.ProviderHttp`.
- *ProviderHttp*: per-provider minimum request gap (openlibrary/googlebooks 0.2 s, dnb 0.5 s, isbndb/hardcover/amazon 1 s), retry with exponential backoff (0.5 s, 1 s) on 429/5xx/transport errors (a numeric `Retry-After` is honoured, capped at 5 s), in-memory TTL cache (10 min, 256 entries, successes and 404s, key includes headers) for lookups, no cache for prices, 2 MB response cap. Errors are `ProviderError` with user-presentable, URL- and secret-free messages.
- *Normalisation* (`providers/normalise.py`): language to ISO 639-1 (639-2/B/T, names), dates keep their precision, authors "First Last" without translator roles, categories split on ` / `, title-cased, deduplicated, machine tags dropped, max 8, all text NFC (DNB sends decomposed umlauts), `binding` from format words (DE/EN).
- *Lookup*: `GET /lookup/barcode/{code}?provider=` responses add `merged` (best-of-all candidate, default provider preferred, `field_sources` per field; also `services.candidate_merge.merge_candidates(candidates, preferred)`) to the contract. Omitted `provider` = default provider, falling back (also on error) through the other active providers by priority and returning every attempt; `all` = every active provider concurrently; `<key>` = exactly that one (404 `provider_not_found`; 422 `provider_not_configured` when disabled/unconfigured, `unsupported_capability`). Each provider call has `BOOKLIB_PROVIDER_TIMEOUT_S` (default 8 s); a crash is reported as `Unexpected provider failure (<Type>)`. A clean miss is `ok:true, candidate:null`. `GET /lookup/text` uses the same selection over providers with `search_by_text`, groups are `{provider, ok, error, candidates}`, confidence = `services/match_score.confidence` (token-level fuzzy match with OCR confusions rn/m, vv/w, 0/o, 1/l, 5/s, stopword down-weighting, accent/case folding, 0.7 title + 0.3 author), top 10 per provider. Text candidates from work-level sources (Open Library, Hardcover) carry no barcode.
- *Import*: `POST /lookup/candidate/import {candidate, extra?}` (201; `extra` = `BookUpdate` fields overriding the candidate); duplicate barcode is checked before the cover download (409 `barcode_exists` + `details.book_id`); a cover that cannot be fetched (SSRF guard, 404, not an image) is skipped, the book is still created; `metadata_source` = candidate provider.
- *Provider test*: `POST /providers/{key}/test` always answers 200 `{ok, message}` (404 only for unknown keys), works for configured-but-disabled providers, uses ISBN 9780140449136, never echoes secrets.
- *Live prices*: `POST /books/{id}/live/refresh` (auth) asks every active `price` provider (googlebooks `saleInfo`, isbndb merchant offers, amazon offers) by barcode, concurrently; every usable quote (price or non-unknown availability) is appended to `price_history` in the provider's own currency (no FX); the live block is set from the best quote: availability (in_stock, preorder, used_only, out_of_stock) first, then provider priority, never "cheapest" across currencies. Response `{live, answered[], no_data[], failed[{provider,error}]}`; 422 `no_barcode` / `no_price_provider`. `services.live_prices.refresh_all(session_factory, registry, timeout, book_ids?)`, CLI `python -m booklib.refresh_prices [--book-id UUID]` (exit 1 if any book failed), optional in-app loop via `BOOKLIB_PRICE_REFRESH_HOURS` (0 = off; sleeps first, logs and survives every error).
- *Provider specifics*: Open Library = `api/books?jscmd=data` + edition (language, format) + work (description, markdown footer after `---` removed); Google Books keyless quota is currently 0 for shared IPs (HTTP 429), an API key is effectively required, optional `country` for `saleInfo`; DNB = SRU `num=` / CQL `tit="" and per=""`, MARC21 via ElementTree after refusing DTD/entity declarations, C1 non-sorting markers stripped, authors from relator `aut`, list price from 020 $c; ISBNdb prices are USD (`?with_prices=1`); Hardcover = GraphQL (`editions` by ISBN, `search`), a token pasted with `Bearer ` is not doubled; Amazon = PA-API 5 with in-house SigV4 (`providers/sigv4.py`, verified against the AWS docs example), ISBN-10 as ASIN, `SearchItems` for 979 codes. **Amazon announced PA-API 5 is deprecated in favour of the Creators API and answers HTTP 403 `AccessDeniedException` to PA-API calls; the Creators API is not implemented here.**
- *Decision (2026-12-02, coordinator)*: `GET /lookup/barcode/*` and `GET /lookup/text` are **owner-only** (cookie or bearer token; 401 otherwise) because they spend the owner's provider quota. `GET /providers` (list/status) stays public. The MCP lookup tools require a token as well.

**Ops**: `scripts/run_dev.py` (embedded Postgres in `backend/.pgdata`, migrate, seed if empty, serve :8000; admin password `codex-dev-password`), `scripts/dev_db.py`, `scripts/seed_demo.py`, `backend/Dockerfile`, `docker-compose.yml`, `.env.example`.

**Import / export** (`backend/src/booklib/exporting/`, spec: `docs/EXPORT_FORMAT.md`): `format.py` (manifest + `BookRecord`, a subclass of `BookCreate` so the editor's validation applies) · `writer.py` / `export.py` (deterministic ZIP built into a `SpooledTemporaryFile` from one repeatable-read snapshot; digital copies are streamed from the DB in 1 MiB slices) · `reader.py` (zip-slip / bomb / version / hash checks, line-streaming) · `matching.py` (id / barcode / normalised title+author) · `merge.py` (pure update rules) · `importer.py` (savepoint per book, commit per 50, dry run, idempotent) · `settings_io.py` (provider settings without secrets, public settings, dashboards by generic row dump when the table exists) · `sources/` (CSV adapters: `Adapter` = fixed columns + prepare/finish hooks; Goodreads + generic). Entry points: `services/transfer.py` (`export_archive`, `import_archive`, `import_csv`), `api/transfer.py`, CLI `python -m booklib.transfer`. Deviations/additions to section 5: the import result also carries `warnings` (record imported with a caveat, e.g. missing cover), `existing_id` on conflicts, `items_preview` (dry runs) and `settings_imported`; error codes `invalid_archive`, `unsupported_format_version`, `archive_integrity_error`, `invalid_csv`, `export_integrity_error` (500). Memory: export peak is ~constant (spool 8 MiB + 1 MiB slices); import holds one digital copy at a time (peak about 4x the largest single file, like the single-file upload route). The upload size is checked after the framework has spooled the multipart body to disk (no early abort on Content-Length).

**Analytics platform as built** (`backend/src/booklib/services/analytics/`; routes `api/analytics.py` + `api/dashboards.py`; schemas `schemas/analytics.py`, `schemas/dashboards.py`; migration `0002_dashboards_goals`). One semantic layer (`catalog.py`: one `Measure`/`Dimension`/filter-field entry each) feeds one engine; dashboards, insights, health, goals and the legacy `/stats` routes are all clients of it. Modules: `kinds` (value kinds + operators) · `groupings` + `buckets` + `temporal` (how a dimension turns into SQL, labels and gap-fill domains) · `filters` (FilterGroup → SQL, `BookFilters` bridge) · `validation` + `issues` (agent-friendly 422) · `plan` → `compiler` → `results` (two-stage plan, SQL, normalisation/gap-fill/drill) · `engine` (budget + timeout) · `cache` · `drilldown` · `describe` (catalog) · `insight_rules` / `insights` · `health` · `goals` · `legacy` · `dashboards` + `seeds` + `widget_rules` + `widget_check`.

*Query language* (`POST /analytics/query`, strict: unknown JSON keys are 422):

| key | meaning |
|---|---|
| `measures` | 1-20 measure keys (default `["books"]`). Aggregates over books; see `GET /analytics/catalog` for all 25 (`books, pages, authors_distinct, series_distinct, publishers_distinct, languages_distinct, avg_rating, rated_books, avg_pages, spent, avg_price, live_value, value_delta, value_delta_pct, read_pct, completion_rate, books_read, unread_books, pages_read, avg_days_to_finish, files, books_with_files, signed, first_editions, rare_books`). |
| `dimensions` | 0-3 dimension keys to group by (30: `author, category, tag, series, publisher, language, location, shop, binding, rarity, condition, read_status, rating, pages, price, published_year, published_decade, added_at, bought_at, started_at, finished_at, added_weekday, added_month, finished_month, finished_weekday, signed, first_edition, has_cover, has_file, has_barcode`). Types: `categorical`, `numeric` (bucketed), `temporal` (periods), `multi_value`. A key that is both a measure and a dimension (`signed`) cannot be used as both in one query (rows are keyed by name; 422). |
| `filter` | `FilterGroup`: `{op: and\|or, children:[FilterRule \| FilterGroup]}`, a rule is `{field, op, value}`. Depth <= 6, <= 100 nodes, <= 500 values per list. Fields = every dimension plus filter-only fields (`q`, `id`, `title`, `subtitle`, `summary`, `barcode`, `isbn10`, `edition`, `series_index`, `live_price`, `metadata_source`, `lent_to`). Operators per value kind: text/array `eq neq in nin contains is_null not_null`; enum `eq neq in nin is_null not_null`; number/integer/date `eq neq in nin gt gte lt lte between is_null not_null`; bool `eq neq`; uuid `eq neq in nin`. `between` is inclusive `[lo, hi]`; `neq`/`nin` also match NULL; array fields (author/tag/category) match when ANY element matches; `eq` on `read_status`, `rarity`... takes the enum value. An empty group matches everything. |
| `book_filters` | the `/books` filter params as an object (`{"author":["X"],"language":["en"],"rating_min":4}`); AND-ed with `filter`. Same semantics as `GET /books` (`services/analytics/filters.from_book_filters` is the bridge). |
| `date_range` | `last_30d`, `last_90d`, `last_12m` (first day of the month 11 months back .. today), `ytd`, `all`, or `{from, to}` (inclusive ISO dates). Applied to the temporal dimension named by `date_field` (default `added_at`; also `bought_at, started_at, finished_at`). |
| `time_grain` | `day\|week\|month\|quarter\|year` (default `month`) for temporal dimensions. Weeks start on Monday. Period labels are the ISO date of the period start. |
| `sort` | `[{by, dir?}]`, `by` must be one of the query's measures/dimensions. Default: ordered dimensions (temporal, numeric/bucketed, year/decade) in natural order, otherwise the first measure descending; ties are broken by the dimension values. `Unknown` (books without a value) is a regular row. |
| `limit` | rows, 1-1000 (default 1000); `meta.truncated` says whether more existed. |
| `compare` | `previous_period` (the window of equal length right before `date_range`) or `previous_year` (the same dates one year earlier). Needs a `date_range` other than `all`. The result gains `comparison:{range, rows, totals, delta:{measure:{abs,pct}}}`. |
| `bucket_overrides` | `{dimension: {size: n}}` or `{dimension: {edges:[e0,e1,...]}}` for numeric dimensions (`pages, price, rating`). Edges give `< e0`, `e0-e1`, ..., `last+`. Without an override widths are chosen automatically (1-2-5 steps, <= ~10 buckets). |
| `gap_fill` | default `true`: empty periods/buckets/values of enum-like and bounded dimensions are returned with zeros so charts have no holes. Skipped when sorted by a measure, truncated, the domain has more than 1000 points (120 for year/decade) or the result would exceed 5000 rows. |

Result: `{columns:[{key,label,kind: dimension\|measure,type,unit,format,grain}], rows:[{<dimension>: label, <measure>: number}], drill:[FilterGroup], totals:{<measure>: number}, comparison?, meta:{row_count, truncated, limit, elapsed_ms, sql_ms, cached, time_grain?, date_range?}}`. `drill[i]` is the filter that selects exactly row *i*'s books (AND it with `filter`/`book_filters`/`date_range` when calling `POST /analytics/books`). Numbers are JSON numbers rounded to 4 decimals; money is in the library currency. Multi-value dimensions (author, category, tag) fan out, so rows can add up to more than `totals`; `totals` are computed without dimensions (each book counted once, `authors_distinct` etc. de-duplicated). The `Unknown` row collects books without a value.

*Errors*: unknown or ill-typed keys are `422 invalid_query` with `details.errors:[{loc, message, type:"catalog", valid:[...], suggestion?}]` (all problems at once; the message lists the valid keys and a did-you-mean). Queries running longer than 5 s (`SET LOCAL statement_timeout`) are `504 query_timeout`.

*Example 1* — collection by category: `{"measures":["books","avg_rating","live_value"],"dimensions":["category"]}` →
`rows:[{"category":"Fiction","books":54,"avg_rating":3.6579,"live_value":3313.34},{"category":"Non-fiction","books":10,"avg_rating":3.1875,"live_value":93.48}]`, `totals:{"books":64,"avg_rating":3.5761,"live_value":3406.82}` (demo seed; 54 + 10 = 64 because each demo book has one category), `drill[0]:{"op":"and","children":[{"field":"category","op":"eq","value":"Fiction"}]}`.

*Example 2* — quarterly spend on rare or signed books vs. the year before: `{"measures":["spent","books"],"dimensions":["bought_at"],"time_grain":"quarter","date_field":"bought_at","date_range":"last_12m","compare":"previous_year","filter":{"op":"or","children":[{"field":"rarity","op":"in","value":["rare","very_rare","legendary"]},{"field":"signed","op":"eq","value":true}]}}` → four quarter rows (empty quarters present with `spent:0`), `totals:{"spent":376.18,"books":2}`, `comparison.delta:{"spent":{"abs":-1805.58,"pct":-82.76},"books":{"abs":-1.0,"pct":-33.33}}`.

*Example 3* — page-count histogram with custom edges: `{"measures":["books"],"dimensions":["pages"],"bucket_overrides":{"pages":{"edges":[200,400,800]}}}` → `[{"pages":"< 200","books":8},{"pages":"200–400","books":30},{"pages":"400–800","books":23},{"pages":"800+","books":3}]`.

*Endpoints*: `POST /analytics/query` (public read, like all analytics reads) · `POST /analytics/books` (drill-down; body = `filter`, `book_filters`, `date_range`, `date_field`, `sort`, `limit` <= 200, `offset` → `{items:[BookSummary], total, limit, offset}`) · `GET /analytics/catalog` (measures, dimensions with kind/type/bucket info/example values, filter fields, operators per kind, `time_grains`, `date_presets`, `compare_modes`, `limits`, `widget_types` with their shape rules) · `GET /analytics/insights?limit=` (1-50, default 12) · `GET /analytics/health` · `GET /analytics/goals?year=` and `PUT /analytics/goals?year=` (auth) · `GET|POST /dashboards`, `PUT /dashboards/order`, `POST /dashboards/restore-defaults`, `GET|PUT|DELETE /dashboards/{id}` (writes need auth) · legacy `GET /stats/overview`, `/stats/top?by=&measure=&limit=`, `/stats/distribution?by=&measure=&time_grain=` (all also take the `/books` filter params; fixed response shapes: `{total_books,total_pages,authors,series,publishers,languages,rated_books,avg_rating,read_books,unread_books,spent,live_value,value_delta,files}`, `{by,measure,items:[{name,value}]}`, `{by,measure,buckets:[{label,value}]}`).

*Insights*: each rule in `insight_rules.py` is a pure function over plain facts returning one `Insight{id,kind,title,text,value,severity,priority 0-100,filter,spark?}` or `None`, with a minimum-sample guard (e.g. composition needs 8 books, busiest month 12, busiest weekday 14, author rules 3 books, reading pace 3 books read in 12 months and 3 unread, streak 5 finished books and a 3-week run, spend trend 4 purchases and a non-zero previous period, language mix 10 books). `insights.py` gathers the facts through the engine (`gather`), applies all rules (`build`) and sorts by priority then id; an empty or tiny library simply yields fewer (or zero) items. The two most common data gaps from the health report are appended as `health.*` insights.

*Health*: `checks` = filter-language checks (missing cover, barcode, pages, category, language, summary, price, publisher, publication year; read-but-unrated; series without volume number) whose count, examples and `filter` all come from the same rule list, plus Python checks: `duplicates` (normalised title without leading article + first author), `invalid_barcode` (GS1 check digit), `barcode_clash` (barcodes one digit/swap apart or sharing an ISBN-10), `author_spelling` (same name after folding case/accents/word order, or >= 90 % similar for names of >= 8 characters). `score` = 0-100 weighted share of filled (book, field) slots (weights: cover 3, barcode 3, pages 2, category 2, language 2, summary/price/publisher/published year 1), `null` for an empty library.

*Goals*: stored as `app_settings` key `analytics.goals` = `{reading_target, buying_target, buying_budget}`; `PUT` is a partial merge (omitted keeps, `null` clears; all values > 0). Progress per goal: `{target, done, pct, expected_by_now, projected, status: done\|ahead\|on_track\|behind\|missed\|upcoming, on_track}` from a linear pace with a tolerance of 10 % of the target (at least one book). Reading = `books_read` by finished date in the year, buying count = `books` and spend = `spent` by purchase date; for the budget lower is better (over budget = `missed` at any time).

*Dashboards*: table `dashboards(id, slug unique-nullable, name, icon, is_default (partial unique index: at most one), definition jsonb {global_filter, date_range, widgets[]}, position, created_at, updated_at)`. `DashboardOut` adds `slug` and `builtin`. A widget is `{id, type, title, query?, viz, layout:{x,y,w,h}}` on a 12-column grid, discriminated by `type` (17 types: kpi, bar, column, line, area, pie, donut, treemap, scatter, heatmap, histogram, radar, table, pivot, leaderboard, insight, text); each query is validated against the catalog at save time and checked against per-type shape rules (`widget_rules.py`, e.g. `kpi` = exactly 1 measure and no dimension, `heatmap` = 2 dimensions + 1 measure, `scatter` = 1 dimension + 2-3 measures, `line`/`area` = temporal first dimension). KPI widgets may carry `viz.sparkline:{dimension,time_grain?}` (the trend query is derived from the widget's own query) and use `compare` in their query for the delta. The five built-ins (slugs `overview, reading, collecting, authors, health`; 12-15 widgets each) are created lazily on the first `GET /dashboards` under a Postgres advisory lock and an `app_settings` flag; deleting one is permanent until `POST /dashboards/restore-defaults`. Dashboard-level `global_filter`/`date_range` are stored for the client to merge into each widget query (the engine does not apply them implicitly).

*Performance*: indexes `ix_books_updated_at, buy_date, read_date, started_date, series_name, language` (migration 0002); every query runs with `SET LOCAL statement_timeout = 5000`; identical queries are served from an in-process LRU (256 entries) keyed by `sha256(today | query JSON)` and flushed whenever the data version `(max(books.updated_at), count(books), count(book_files), count(price_history))` changes, so edits, deletes, uploads and price refreshes invalidate it (`meta.cached` tells). Multi-worker deployments get one cache per worker; correctness does not depend on it.

*Deviations from section 5*: `meta` carries `elapsed_ms` next to `sql_ms`, `limit`, `cached`, `time_grain`, `date_range`; rows come with a parallel `drill` array; errors use the dedicated code `invalid_query` (HTTP 422) with `valid`/`suggestion` per problem; dashboards have `slug`/`builtin` columns beyond the sketched table and seed lazily rather than in the migration; goals live in `app_settings` instead of a table; the catalog also lists filter-only fields and widget shape rules; `date_range` presets include `last_90d`; `POST /analytics/query` and `/books` are public like the other reads; the measure cap per query is 20.
