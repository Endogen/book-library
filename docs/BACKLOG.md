# Open topics to revisit

Collected from the multi-perspective code review (see the "Multi-perspective code review" entry in `LOG.md`).
Nothing here is decided. Each item says what was found and where, so it can be picked up cold.

## Needs a decision

1. **What anonymous visitors can see.** Everything the owner enters is public by design: `GET /books/{id}` and the list return `buy_price`, `buy_date`, `bought_at`, `condition`, `notes`, `lent_to`, `location`. `/analytics/*` and `/stats/*` expose spend totals, and `GET /files/{id}` serves every uploaded ebook/PDF. Hiding these from non-owners means stripping them in `BookOut`/`BookSummary` for non-owners, plus frontend work. A product decision.
2. **API token power.** `api/tokens.py` only needs `AuthDep`, so a leaked agent token can create and revoke other tokens. Option: make `/tokens` session-only.
3. **Logout.** It only clears the cookie, so a stolen session cookie stays valid for up to 30 days (until the password changes). Option: server-side session revocation.
4. **First-run setup.** `POST /auth/setup` is open while no password exists. If `BOOKLIB_ADMIN_PASSWORD` is unset on a public host, anyone can claim the site.
5. **Signed export link.** The MCP `export_collection` link is a bearer credential in the query string: replayable for 10 minutes, not tied to the issuing token (revoking the token does not kill it), can end up in access logs.
6. **MCP fail-open.** `mcp/caller.py` `caller_of(None)` returns LOCAL (full write access) if the SDK ever delivers a message without an HTTP request. Option: mark stdio explicitly.
7. **Security headers.** `next.config.ts` sets nosniff, Referrer-Policy, X-Frame-Options and Permissions-Policy, but no CSP and no HSTS. A CSP needs a nonce strategy under Cache Components. There is also no `global-error.tsx` (an error in the root layout has no fallback UI).
8. **Bulk tagging.** `docs/ARCHITECTURE.md` mentions it, but there is no UI (the dead `useBulkTag` hook was removed). Build it, or drop it from the docs?
9. **ISBN update side effect.** `PATCH {"isbn10": X}` silently rewrites an existing `barcode` to the ISBN-13 derived from X. Looks intentional, but surprising.
10. **Unused but documented routes.** `/stats/*` (3 routes, `services/analytics/legacy.py`, described as "for simple clients") and `GET /books/{id}/price-history` (price history is already in the book detail). Keep or delete?
11. **Frontend container.** There is no Dockerfile for the frontend, so `docker compose` cannot serve the site. `next.config.ts` reads `BOOKLIB_BACKEND_URL` at build time for the rewrites (needs a build arg) and the app has no `output: "standalone"`.
12. **Settings validation.** `ui.columns` and `locale` in settings are unvalidated (a 10 000-character column name was accepted).
13. **Open Library dates.** Open Library text search fills `published_date` with `first_publish_year` (the work's year, not the edition's); it can win in the merged candidate when other providers have no date.
14. **Reader.** `parsePhotoRoute` says a reload on `review` returns to capture, but only `read` is redirected (a reload on `review` shows a blank manual form with title and author). The reader's close uses `window.location.assign` (hard navigation) on Escape. Both may be intentional.
15. **File removal in the book form.** Should a failed removal keep the list visible with an inline error (current) or revert optimistically?
16. **Un-exporting internal-only exports.** About 55 symbols are exported but only used in their own file (`knip`). Dropping the `export` is cosmetic churn; some are `*Props` types that may be wanted public.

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
