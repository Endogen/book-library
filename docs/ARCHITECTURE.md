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
- Collector: `tags text[]`, `categories text[]`, `condition` (enum: mint, near_mint, very_good, good, fair, poor), `buy_price`, `buy_currency`, `buy_date`, `bought_at`, `is_signed bool`, `is_first_edition bool`, `read_status` (unread, reading, read, abandoned), `read_date`, `location` (physical shelf), `lent_to`, `notes`.
- Live: `live_price`, `live_currency`, `live_availability` (in_stock, out_of_stock, unknown, preorder, used_only), `live_source`, `live_url`, `live_checked_at`. History in **price_history**(`id, book_id, price, currency, availability, source, checked_at`).
- Meta: `metadata_source` (provider key it was imported from), `created_at`, `updated_at`.
- `search_vector tsvector` generated from title, subtitle, authors, summary, tags, categories + GIN index; trigram index on title/authors (`pg_trgm`).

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

**Stats** (`GET /stats/...`, all accept the same filter params as `/books` so the stats page is filterable)
- `/stats/overview` → totals: books, pages, authors, avg rating, read %, total spent, est. current value, files count, added this month/year, longest/shortest, oldest/newest published.
- `/stats/distribution?dimension=<pages|year|decade|rating|rarity|condition|binding|language|read_status|category|tag|author|publisher|series|price|added_month>&bucket=<n?>` → `[{label, value, extra?}]` (pages/price/year use bucketed histograms).
- `/stats/top?metric=<rating|pages|price|value|recent|oldest>&limit=` → books.
- `/stats/timeline?granularity=month|year&metric=added|spent|pages_read|read` → time series.
- `/stats/cross?x=<dim>&y=<dim>` → matrix (e.g. category × read_status).
- `/stats/value` → spent vs live value, biggest gainers/losers.
- `/stats/authors` → per-author count, pages, avg rating.

**Import / export**
- `POST /export` (public read? **no — auth**) body `{ids?: uuid[], include_files: bool=true, include_images: bool=true}` → single file download `codex-export-<date>.codex` (see §6). `GET /export?ids=a,b` convenience for small selections.
- `POST /import` (auth, multipart `file`, `dry_run=false|true`, `strategy=skip|update`) → `{imported, skipped, updated, conflicts:[{title, reason}], errors:[...]}`. Dedupe key: barcode if present, else exact (normalised title + first author). Idempotent.

**Settings / tokens**: `GET/PUT /settings` (auth to PUT), `GET/POST/DELETE /tokens` (auth), `POST /auth/change-password`.
**Health**: `GET /health` → `{status, db}`.

## 6. Export format (`.codex`)
One ZIP container (stored/deflate), identical for whole-collection and selection exports:
```
manifest.json        {format:"codex-library", version:1, exported_at, generator, counts:{books,images,files}, include_files}
books.jsonl          one Book JSON per line (full fields, ids preserved, cover/spine as image refs "images/<sha256>")
images/<sha256>.<ext>
files/<book_id>/<filename>   (digital copies; omitted if include_files=false)
provider_settings.json (only in full export; secrets excluded)
```
Importer rejects unknown major version, tolerates unknown fields, validates every record, and streams (does not load whole archive in RAM).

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
| `/stats` | Statistics dashboard with filters (URL-synced). |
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

**Reader**: two-page open-book spread on desktop (single page on mobile), 3D page-curl turn animation, cover-opening intro animation, EPUB (epubjs), PDF (pdfjs), TXT/MD (own paginator); remembers position per book (localStorage + server-side `reading_progress` — optional), font size/theme controls, keyboard + swipe.

**Mobile-first add flow** (logged in; FAB “+” on every page on touch devices): bottom sheet → *Scan barcode* (camera live ZXing; torch toggle; falls back to manual entry), *Photo of cover* (camera capture → tesseract.js OCR → guessed title/author editable → `/lookup/text`), *Manual* (all fields + take cover photo). Scan wizard result screen: default provider result pre-selected, chips to compare **every other provider's result** side by side and cherry-pick fields; duplicate warning if barcode already owned.

## 9. Quality bar
- Responsive: verified at 360, 768, 1280, 1920 widths; touch targets ≥ 44px; safe-area insets; no horizontal scroll.
- a11y: keyboard navigable, focus rings, ARIA for dialogs/tabs, contrast AA, reduced motion.
- Performance: image `Cache-Control: immutable`, thumbnails (`?w=` param on image route, cached), list virtualisation, SSR for first paint of `/`.
- Security: argon2/bcrypt hash, secrets never in API responses, upload size limits (`BOOKLIB_MAX_UPLOAD_MB`, default 200), content-type sniffing, SSRF guard on `cover-from-url` (block private IPs).
- Seed script `scripts/seed_demo.py` creating ~60 demo books with covers for visual review.
