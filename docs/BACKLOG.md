# Open topics to revisit

Everything that was on this list has been done; see `LOG.md` ("Backlog round one", 2026-12-03, "Backlog round two" and "Backlog round three", 2026-12-04). What is below is what truly remains.
Each item says what was found and where, so it can be picked up cold.

## Left alone

- **ISBNdb `search_text` with an author is not verified against the live API.** The request shape is pinned by a test and a comment says so; ISBNdb's official docs answer 403 to automated fetches and there is no API key on hand. Check it once with a real key.
- **The CI workflow is young.** The run after round three is green on all jobs (including add-by-photo with the bolder cover fixture), but `actionlint` was never run on the workflow file.
- **`npm audit` (dev only):** `cross-spawn` and `js-yaml` inside the schema generator `@hey-api/openapi-ts`; no safe fix exists yet (see ARCHITECTURE "Dev-only audit findings"). The production risk (`epubjs` -> `@xmldom/xmldom`) is the accepted one.
- **Production vs. dev 404 mechanics:** `src/proxy.ts` and `app/book-not-found/page.tsx` branch on `NODE_ENV` because `next dev` and `next build` need different mechanics for the status code. Re-check when upgrading Next.

## Left open after the multi-angle review (2026-12-04)

Decided and done the same day: refused dashboards are reported, "Select all" takes the whole filtered result, the demo mocks every transfer route, MCP no longer installs REST pieces, one bulk tag/delete service, mypy in CI, `shadcn`/`recharts`/`pytest-cov` dropped. Decided to keep: per-token MCP rate limits (anonymous MCP is off by default), and the Google Books price (the API only offers Google Play prices; there is no print price to choose).

- **`src/demo` is outside the module-boundary lint rule**, and `features/book/book-metadata.ts` imports the demo dataset. Make `demo` a layer only `src/app` may import (lint rule and `architecture.test.ts`) and move the demo title lookup into the `app/books/[id]` routes.
- **The list view's header checkbox selects the loaded rows only** (labelled "Select all loaded books"); the bulk bar's "Select all" takes the whole result.
- **A bulk delete over 10,000 books is sent in chunks**; when a later chunk fails, the earlier ones stay deleted (the user sees an error).
