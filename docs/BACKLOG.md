# Open topics to revisit

Everything that was on this list has been done; see `LOG.md` ("Backlog round one", 2026-12-03, and "Backlog round two", 2026-12-04). What is below was found while doing it and left alone on purpose.
Each item says what was found and where, so it can be picked up cold.

## Left alone

- **A missing book still answers HTTP 200.** `/books/[id]` for an unknown id sets the "Book not found" title but renders the client-side empty state with status 200 (`features/book/book-metadata.ts`, the route page). Fix: `notFound()` from the server component when the backend says 404.
- **"Maximum update depth exceeded" warning in the shelf on narrow viewports.** Seen 10-27 times per parallel 3-project e2e run in the dev server, never in single runs: `useEffect(() => virtualizer.measure(), [rows, virtualizer])` in `features/collection/views/shelf-view.tsx:49` re-ran about 1,800 times because `rows` was recomputed with a changed `box` identity (the toolbar loses a line when "showing 60" disappears, so `top` moves 334 -> 286). No test fails. Fix: a test of `useElementBox` + `ShelfView` under a toolbar-height change, then break the feedback loop.
- **Dashboards GET routes carry no `Cache-Control`.** The public analytics routes now do (`api/caching.py`); `/dashboards` and `/dashboards/{id}` differ for the owner and would need the same private/public split.
- **`features/book-form/save.ts` still casts a candidate** (`candidate as Parameters<...>[0]`): `BookCandidate` carries default-filled fields the request never sends. Removing the cast means parsing through the schema, which changes the request body.
- **ISBNdb `search_text` with an author** is tested against fixtures only; it was not checked against the live API (no key on hand).
- **Orphan-image cleanup is cron-only** (`python -m booklib.cleanup_images`); there is no in-app background loop or `config.py` setting for it.
- **The ESLint boundary rule cannot see** relative imports that climb out of a feature or dynamic `import()`; `src/architecture.test.ts` covers those. One type-only file cycle remains inside `book-form` (`form-parts.tsx` <-> `use-form-flow.ts`), erased at runtime.
- **Backend quirk kept on purpose:** `published_decade` drill values are strings for observed rows and ints for gap-filled ones; the mock engine reproduces it (`fixtures/analytics`).
- **The CI workflow has only been run locally** (every job's commands, in a clean clone); the first run on GitHub may need small fixes (`actionlint` was not available).
