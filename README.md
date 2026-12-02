# Codex — your personal book library

A website for one person's book collection. The front page shows the books directly; you log in only to add or edit.

- **Three ways to browse:** shelf (3D spines), library (cover grid, like Steam), list (configurable table)
- **Add books** by scanning or typing a barcode, photographing the cover (OCR in the browser), or by hand — with metadata from Open Library, Google Books, Hardcover, DNB, ISBNdb and Amazon, comparable side by side
- **Everything in PostgreSQL**, including cover images and digital copies (EPUB, PDF, TXT, MD), which open in an online "real book" reader
- **Analytics platform**: dashboards, explorer, insights, data-quality report, goals
- **Export / import** one `.codex` file (whole library or a selection), plus Goodreads CSV import
- **REST API and MCP server** so AI agents can manage the collection (`docs/MCP.md`, `/llms.txt`, `/api/docs`)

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

Put it behind HTTPS (the camera scanner only works on HTTPS or localhost) and set `BOOKLIB_COOKIE_SECURE=true`.
The compose file has not been run on the development machine (no Docker there), so treat it as a starting point.

## Configure

Metadata providers, API keys, columns and tokens are set in the app under **Settings**. Environment variables are listed in `.env.example`.
Open Library works with no key. Google Books effectively needs a key. Amazon's PA-API is deprecated by Amazon and may not work.

## Tests

```powershell
cd backend;  uv run pytest          # 975 tests, ~6 min, real embedded Postgres
cd frontend; npm run typecheck; npm run lint; npm test; npm run test:e2e
```

## Docs

- `docs/ARCHITECTURE.md` — contract, data model, API, and "as built" notes
- `docs/MCP.md` — connect Claude Desktop / Claude Code / Cursor
- `docs/EXPORT_FORMAT.md` — the `.codex` file format
- `docs/LOG.md` — what was built, why, and how it was proven
- `frontend/README-ARCH.md` — frontend conventions
