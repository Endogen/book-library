# Codex — your personal book library

A website for one person's book collection. The front page shows the books directly; you log in only to add or edit.

- **Three ways to browse:** shelf (3D spines), library (cover grid, like Steam), list (configurable table)
- **Add books** by scanning or typing a barcode, photographing the cover (OCR in the browser), or by hand — with metadata from Open Library, Google Books, Hardcover, DNB, ISBNdb and Amazon, comparable side by side
- **Everything in PostgreSQL**, including cover images and digital copies (EPUB, PDF, TXT, MD), which open in an online "real book" reader
- **Analytics platform**: dashboards, explorer, insights, data-quality report, goals
- **Export / import** one `.codex` file (whole library or a selection), plus Goodreads CSV import
- **REST API and MCP server** so AI agents can manage the collection (`docs/MCP.md`, `/llms.txt`, `/api/docs`)

**[Try the live demo](https://endogen.github.io/book-library/)** — the real frontend running entirely in your browser, no account needed (`docs/DEMO.md`).

## A look around

Every picture is the demo library that `scripts/run_dev.py` seeds (64 books), in the app's light "paper" and dark "reading room" themes.

### Browse your way

| | |
|---|---|
| ![Library view](docs/screenshots/library.png) | ![Shelf view](docs/screenshots/shelf.png) |
| **Library**: a cover wall like a game library. Hover a book to lift it and read its details in the banner above. | **Shelf**: books standing on a shelf, sized by their real dimensions (3D spines, page-count thickness). |
| ![List view](docs/screenshots/list.png) | ![Book preview](docs/screenshots/preview.png) |
| **List**: a table you configure: pick, order and resize columns, sort, export to CSV. | **Preview**: click any book for a quick look without leaving the page, step to the next or previous book with the arrows. |

Filters (reading status, rarity, tags, categories, rating, price, year ...) sit in a sidebar you can hide, and every view and filter lives in the URL, so any state is a shareable link.

![Book page](docs/screenshots/book.png)

A book has its own page: facts, your notes and condition, price history, related books, and a button to read the digital copy online.

### Read online

![Reader](docs/screenshots/reader.png)

EPUB, PDF, TXT and Markdown copies open in a "real book" reader with chapters, search, bookmarks and typography settings. Reading progress is remembered.

### Add books quickly

![Add a book](docs/screenshots/add.png)

Scan or type the barcode (the camera scanner also does several books in a row), photograph the cover (the title and author are read in your browser), or enter everything by hand. Metadata comes from Open Library, Google Books, Hardcover, DNB, ISBNdb and Amazon and can be compared side by side.

Codex installs as an app (Chrome: *Install app* / *Add to Home screen*). On Android, the installed app then appears in the system's *Share* menu: share a picture from a scanner app or the gallery to Codex, then either add a book from it (the cover-photo flow) or make it the cover of a book you already have (straighten and crop it, then save). Share targets are an Android feature (Chrome and other Chromium browsers); iOS does not offer them.

### Understand your collection

| | |
|---|---|
| ![Analytics dashboard](docs/screenshots/analytics.png) | ![Explorer](docs/screenshots/explorer.png) |
| **Dashboards**: five built in (overview, reading, collecting and value, authors and series, library health); build and arrange your own. | **Explorer**: ask the library a question by picking measures and groupings; save the answer as a dashboard widget. |

### Settings, and on your phone

| | |
|---|---|
| ![Settings](docs/screenshots/settings.png) | <img src="docs/screenshots/mobile-shelf.png" alt="The shelf on a phone" width="260"> |
| **Settings**: providers and API keys, library defaults, appearance, import and export, security, API tokens for agents. | **Mobile first**: every view works with a thumb, with a bottom navigation bar. |

## Run it locally (no Docker, no installed Postgres)

Requirements: Node 20+ and [uv](https://docs.astral.sh/uv/).

```powershell
# 1. backend: embedded PostgreSQL + migrations + 64 demo books, on :8000
cd backend
uv run python ../scripts/run_dev.py

# 2. frontend (second terminal), on :3000
cd frontend
npm install
npm run build
npx next start -p 3000
```

Open http://localhost:3000. Demo owner password: `codex-dev-password` (set `BOOKLIB_ADMIN_PASSWORD` to change it).
For frontend development use `npm run dev` instead of build/start.

## Run it on a server (Docker)

```powershell
copy .env.example .env     # set POSTGRES_PASSWORD, BOOKLIB_ADMIN_PASSWORD, BOOKLIB_SECRET_KEY
docker compose up -d
```

This starts PostgreSQL, the API (published on `127.0.0.1:8000` only) and the web app on `:3000`. Put a reverse proxy with
HTTPS in front of the web app (the camera scanner only works on HTTPS or localhost) and set `BOOKLIB_COOKIE_SECURE=true`
and `BOOKLIB_PUBLIC_URL=https://your-host`. The compose file turns on `BOOKLIB_TRUST_PROXY` (login throttling then uses the
client address your proxy appends to `X-Forwarded-For`, read from the right; `BOOKLIB_TRUSTED_PROXY_HOPS`, default 1, is how
many proxies of yours append). The web app's image is built with the backend's address
(`BOOKLIB_BACKEND_URL=http://backend:8000`, a build arg of the `frontend` service) because `next build` fixes the `/api`
and `/mcp` rewrites. The compose file has not been run on the development machine (no Docker there), so treat it as a
starting point; the web app's standalone build itself is checked locally (`NEXT_STANDALONE=1 npm run build`, then
`node .next/standalone/server.js`).

## Configure

Metadata providers, API keys, columns and tokens are set in the app under **Settings**. Environment variables are listed in `.env.example`.
Open Library works with no key. Google Books effectively needs a key. Amazon's PA-API is deprecated by Amazon and may not work.

Housekeeping: deleting a book or replacing its cover leaves the old image in the database. Run `cd backend && uv run python -m booklib.cleanup_images` now and then (daily from cron is fine; `--dry-run` only reports, `--grace-minutes N` keeps recent uploads, default 60) to remove images no book uses. Or let the app do it: set `BOOKLIB_IMAGE_CLEANUP_INTERVAL_MINUTES` (e.g. `1440` for daily; `0` = off, the default) and `BOOKLIB_IMAGE_CLEANUP_GRACE_MINUTES` (default 60); with several workers only one sweeps at a time.

## Tests

```powershell
cd backend;  uv run pytest          # about a thousand tests, several minutes, real embedded Postgres
cd backend;  uv run ruff check; uv run ruff format --check; uv run mypy   # lint, format, types
cd frontend; npm run typecheck; npm run lint; npm test; npm run test:e2e
```

**API contract**: `docs/openapi.json` is the backend's OpenAPI document and `frontend/src/lib/api/generated/` the zod schemas generated from it. After changing a backend model run `cd frontend; npm run api:generate` (exports the document through `scripts/export_openapi.py`, then regenerates) and commit both; `npm run api:check` (Node only) fails when the generated code does not match `docs/openapi.json`, and `schemas/drift.test.ts` fails when a hand-kept schema in `src/lib/api/schemas` no longer matches a backend model.

**CI** (`.github/workflows/ci.yml`, on pushes to `main` and pull requests): `ruff check`, `ruff format --check`, `mypy` and `pytest` for the backend; `tsc --noEmit`, `eslint` and `vitest` for the frontend; the live-contract tests (`npm test -- live-contract`), which round-trip every endpoint family through the frontend's zod schemas against a real backend started by `scripts/ci_backend.py` (embedded Postgres, demo library, stub price providers, no network); and the Playwright smoke suite on desktop. To run the live-contract tests yourself: start `cd backend && uv run python ../scripts/ci_backend.py --port 8300 --pgdata <empty dir>`, then `cd frontend && BOOKLIB_LIVE_URL=http://127.0.0.1:8300 BOOKLIB_LIVE_STUBBED=1 npm test -- live-contract`.

## Docs

- `docs/ARCHITECTURE.md` — contract, data model, API, and "as built" notes
- `docs/MCP.md` — connect Claude Desktop / Claude Code / Cursor
- `docs/EXPORT_FORMAT.md` — the `.codex` file format
- `docs/DEMO.md` — the browser-only demo on GitHub Pages: how it works, how to publish it
- `docs/LOG.md` — what was built, why, and how it was proven
- `frontend/README-ARCH.md` — frontend conventions
