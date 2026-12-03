# Open topics to revisit

Collected from the multi-perspective code review (see the "Multi-perspective code review" entry in `LOG.md`); what has been done is in `LOG.md` ("Backlog round one", 2026-12-03), not here.
Each item says what was found and where, so it can be picked up cold.

## Needs a decision

1. **Content-Security-Policy.** `next.config.ts` now sets HSTS and `global-error.tsx` exists, but there is still no CSP: it needs a nonce strategy under Cache Components (a per-request nonce makes the prerendered shell dynamic).

## Not fixed (verified, left alone)

- **Analytics ignores the owner's currency and locale.** `FormatOptions.currency/locale` exist, but no caller passes them: every analytics money value renders as EUR / `en` (`chart-body.tsx`, `kpi-tile.tsx`, `goals-page.tsx`, `table-model.ts cellText`). Fix: a `useFormatOptions()` from settings threaded through ~10 files; mixed-currency semantics are an owner call.
- **No global 401 handling.** When the session expires, `qk.auth` stays "authenticated" until a feature handles the error itself. Fix: a `MutationCache`/`QueryCache` `onError` that invalidates `qk.auth` on 401.
- **Orphaned images.** Nothing deletes `images` rows after a book is deleted or its cover replaced (storage grows). Fix: cleanup job.
- **ISBN normalisation** accepts non-ASCII digits (`\d` matches them) and rejects an `ISBN`/`ISBN:` prefix.
- **Import atomicity.** With `include_settings`, a malformed `settings.json`/`provider_settings.json` fails with 422 only after the books were committed; `EXPORT_FORMAT.md` says nothing is written on archive failure. Fix: validate the side documents before `import_records`.
- **Login throttle internals.** It keys on `X-Forwarded-For[0]` (client-controlled) when `BOOKLIB_TRUST_PROXY=true`; compose now binds the backend to localhost, but a rightmost-hop or configured-hop-count rule would be sturdier. `LoginThrottle._failures` grows without bound under rotating keys. The IP helper is duplicated in `mcp/gate.py` and `api/auth.py`.
- **Sync Pillow decode** in `services/images.py store_image` runs on the event loop (owner-only, low).
- **Export/import not aborted on unmount** (`use-export-run.ts`, `import-panel.tsx`): leaving the page mid-export still saves the file later.
- **Reader PDF source:** a stale task's `.finally` can delete the new in-flight entry for the same page (duplicate renders only); `highlights(...).then` has no `.catch`; `PdfSource.open` leaks the loading task if `getPage(1)` throws.
- **OCR:** terminating the tesseract worker on abort leaves the pending `recognize` promise unsettled (a closure leaks).
- **Duplicated code:** `lib/upload.ts` and `lib/api/transfer.ts` duplicate the XHR upload plumbing (two `UploadProgress` types); `backup-panel.tsx` re-implements the run states `ExportOutcome` already renders.
- **Live prices:** `_tally` counts a book as updated even if some providers failed, so the cron `failed` count hides partial failures; ISBNdb is hard-coded USD.
- **Provider cosmetics:** `httpx.DecodingError`/`TooManyRedirects` surface as "Unexpected provider failure"; ISBNdb `search_text` ignores `author`; CSV `currency_of` turns any 3-letter word near a price into a currency; `parse_rating("4.5/5")` gives 4.6.
- **Layering:** features have no public surface, so "no feature imports another feature's internals" is unenforced and broken in a few places (add -> book-form, data -> settings/ui and bulk, book -> reader). `settings-page` <-> `data` form an import cycle (move `settings/ui.tsx` to `components/`). `components/shell` imports features (auth, analytics, collection, settings). Backend: `mcp/downloads.py` imports the private `api.transfer._download`; `mcp/runtime.py` builds a fake `Request` to call `api.analytics.get_cache` (move the accessor to `services/analytics`); the `BookCandidate` contract lives in `providers/base.py`.
- **Type casts:** `event.widget.type as never` (dashboard-page), `as never` (collection/views/grouping.ts), `as unknown as Record` (list/columns.ts); 9 backend `# type: ignore[arg-type]` in `services/analytics` (type the dataclass fields as the Literals).
- **Candidate schema:** `bookCandidateSchema` picks fields providers never send (`series_name`, `series_index`, `edition`, `live_*`); `bookInputSchema` lets callers type `live_*`, which the backend `BookCreate` (extra=forbid) rejects.
- **Tests:** several e2e specs use `waitForTimeout` (`chrome-layout`, `add-manual-edit`, `book`, `library-*`, `collection-3d`); `chrome-layout.spec.ts` reads `globals.css` as text (brittle but pins a cross-browser decision); `OcrProvider` (add/photo/ocr-services.tsx) is an unused test seam (use it in a `use-ocr` test or delete); `tsconfig.json` `include` keeps getting scratch `.next-*` dirs added by `next dev`.

## Enhancement ideas

- Book title in the browser tab (`generateMetadata` on `/books/[id]`); tabs and history all say "Book".
- Generate the zod schemas/types from the backend OpenAPI. The hand-kept pairs already drifted once (the live-price refresh bug), and the ~650-line mock analytics engine in `frontend/fixtures/analytics` duplicates the backend engine.
- ESLint `no-restricted-imports` for cross-feature internals and for `components/` importing `features/`.
- Add a live-contract test round trip for the dashboard and live-price endpoints and run it in CI against a real backend; run `ruff` in CI.
- `aria-live` announcement of the result count when filters change.
- Cancellable CSV export with progress for large selections.
- Share one `calendarDate` helper (`book/lib/time.ts`) with add and settings.
- Abort export/import fetches on unmount; race `OcrEngine.recognize` against the abort signal; a `use-ocr` hook test.
- Scheduled orphan-image cleanup; `Cache-Control` on public analytics (the result cache is per process and `/analytics/health` and `/insights` are public and uncached); release the DB connection before the failed-login `sleep` in `auth.login`.
- Replace the mock server's `--disable-warning=MODULE_TYPELESS_PACKAGE_JSON` workaround (it forces `schemas/analytics.ts` to stay import-free) with a bundled or `tsx` runner.
