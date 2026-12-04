# Open topics to revisit

Everything that was on this list has been done; see `LOG.md` ("Backlog round one", 2026-12-03, "Backlog round two" and "Backlog round three", 2026-12-04). What is below is what truly remains.
Each item says what was found and where, so it can be picked up cold.

## Left alone

- **ISBNdb `search_text` with an author is not verified against the live API.** The request shape is pinned by a test and a comment says so; ISBNdb's official docs answer 403 to automated fetches and there is no API key on hand. Check it once with a real key.
- **The CI workflow is new on GitHub.** Every job's commands ran locally in a clean clone, but `actionlint` was not available; watch the first runs. The add-by-photo cover fixture was made bolder for the Linux fallback font and could only be confirmed by CI.
- **`npm audit` (dev only):** `cross-spawn` and `js-yaml` inside the schema generator `@hey-api/openapi-ts`; no safe fix exists yet (see ARCHITECTURE "Dev-only audit findings"). The production risk (`epubjs` -> `@xmldom/xmldom`) is the accepted one.
- **Production vs. dev 404 mechanics:** `src/proxy.ts` and `app/book-not-found/page.tsx` branch on `NODE_ENV` because `next dev` and `next build` need different mechanics for the status code. Re-check when upgrading Next.
