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
- `GET /lookup/barcode/{code}?provider=<key|all>` → `{code, normalised_code, results: [{provider, ok, error?, candidate: BookCandidate|null}], default_provider, duplicate_book_id|null}`. `provider` omitted → default provider only (falls back to next enabled provider by priority if default has no hit). `provider=all` → every enabled provider in parallel (per-provider timeout 8 s, failures isolated).
- `GET /lookup/text?title=&author=&provider=` → `{results:[{provider, candidates: BookCandidate[]}]}` (photo flow).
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

**Providers**: `GET /providers` is public and ordered by priority. Extra field `config` echoes non-secret values only; `has_secrets` covers secret fields. `PUT /providers/{key}`: config values merge (null/blank clears); a provider with missing required fields cannot be enabled; `is_default:true` auto-enables and demotes the previous default; the default cannot be un-defaulted or disabled directly (choose another default first). Until one is chosen explicitly, the first active provider by priority is the implicit default. Not yet implemented here (other agents): `POST /providers/{key}/test`, lookup routes, `POST /books/{id}/live/refresh`.

**Ops**: `scripts/run_dev.py` (embedded Postgres in `backend/.pgdata`, migrate, seed if empty, serve :8000; admin password `codex-dev-password`), `scripts/dev_db.py`, `scripts/seed_demo.py`, `backend/Dockerfile`, `docker-compose.yml`, `.env.example`.

**Import / export** (`backend/src/booklib/exporting/`, spec: `docs/EXPORT_FORMAT.md`): `format.py` (manifest + `BookRecord`, a subclass of `BookCreate` so the editor's validation applies) · `writer.py` / `export.py` (deterministic ZIP built into a `SpooledTemporaryFile` from one repeatable-read snapshot; digital copies are streamed from the DB in 1 MiB slices) · `reader.py` (zip-slip / bomb / version / hash checks, line-streaming) · `matching.py` (id / barcode / normalised title+author) · `merge.py` (pure update rules) · `importer.py` (savepoint per book, commit per 50, dry run, idempotent) · `settings_io.py` (provider settings without secrets, public settings, dashboards by generic row dump when the table exists) · `sources/` (CSV adapters: `Adapter` = fixed columns + prepare/finish hooks; Goodreads + generic). Entry points: `services/transfer.py` (`export_archive`, `import_archive`, `import_csv`), `api/transfer.py`, CLI `python -m booklib.transfer`. Deviations/additions to section 5: the import result also carries `warnings` (record imported with a caveat, e.g. missing cover), `existing_id` on conflicts, `items_preview` (dry runs) and `settings_imported`; error codes `invalid_archive`, `unsupported_format_version`, `archive_integrity_error`, `invalid_csv`, `export_integrity_error` (500). Memory: export peak is ~constant (spool 8 MiB + 1 MiB slices); import holds one digital copy at a time (peak about 4x the largest single file, like the single-file upload route). The upload size is checked after the framework has spooled the multipart body to disk (no early abort on Content-Length).
