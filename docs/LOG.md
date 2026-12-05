# Work log

Short entry per work unit: what, why, how proven. Newest last.

## Backend core

### 1. Foundation + auth (backend)
- **What**: `booklib` package (src layout, hatch), pydantic-settings, async SQLAlchemy engine, app factory
  `booklib.main:create_app`, error envelope + handlers, `/health`, full ORM model + hand-written Alembic
  migration `0001` (enums, generated tsvector + GIN, partial-unique single default provider, price_history,
  images, book_files, provider/app settings, api_tokens), auth (cookie sessions, first-run setup, change
  password, login throttling).
- **Why**: everything else (books, files, providers, MCP) builds on this layer.
- **Deviation**: `pg_trgm` is NOT in the embedded `pgserver` wheel on Windows, so typo-tolerant search uses
  small SQL functions (`booklib_trigrams`, `booklib_trigram_containment`) + GIN on the trigram array, created
  by the migration. Same behaviour in dev, test and docker.
- **Proof**: `tests/test_foundation.py`, `tests/test_auth.py` against real embedded Postgres migrated with
  Alembic (subprocess), per-test TRUNCATE. Failing first: `ModuleNotFoundError: booklib.main`.

### 2. Books, search, facets, tokens, settings (backend)
- **What**: books CRUD with Pydantic normalisation (ISBN-10/13/UPC to EAN-13, tag/author cleaning), `GET /books`
  with every filter, sort and pagination, prefix full-text + typo-tolerant trigram search + barcode match,
  `/books/by-barcode`, `/facets`, API tokens (bearer auth, revocable), `/settings` (public GET, auth PUT).
- **Why**: the collection API every UI/agent builds on; filters live in `services/book_filters.py` so
  analytics can reuse them.
- **Proof**: `test_books_crud.py`, `test_books_list.py` (parametrised filters/sorts/search/typos, SQL-injection
  style queries), `test_tokens_settings.py`. Red first: 404s / import errors before the routers existed.

### 3. Images, covers, digital copies (backend)
- **What**: `POST /images`, `GET /images/{id}` (immutable cache, ETag/304, cached `?w=` thumbnails, EXIF + 1600px
  downscale, sha256 dedupe), cover upload / cover-from-url with an SSRF guard (every hop validated, connection
  pinned to the validated IP), spine colour derived from the cover, file upload/list/delete, `GET|HEAD /files/{id}`
  with Range/If-Range/ETag, TXT/MD `text_content`.
- **Why**: binary content must be cacheable and seekable (readers use Range) and safe (SSRF, content sniffing).
- **Proof**: `test_images.py`, `test_covers.py` (13 blocked-URL cases, DNS-rebind and redirect cases),
  `test_files.py` (206/416, suffix ranges, chunk-boundary ranges over 2 MB, HEAD, 304, invalid content).
  Manual: curl against `run_dev.py` for cover (ETag/304/thumbnail) and Range (206, `bytes */N` 416).

### 4. Providers registry, price history (backend)
- **What**: `providers/` protocol + `register()` with an empty default registry, `provider_settings` service and
  `GET /providers`, `PUT /providers/{key}` (secrets never returned, single default, enable rules);
  `price_history` service and `GET /books/{id}/price-history`; book detail shows the last 30 points.
- **Why**: lets the provider/lookup/live-price agent plug in without touching settings or schema code.
- **Proof**: `test_providers.py` (fake providers), `test_price_history.py`, route-protection meta test in
  `test_auth.py` (every non-public mutating route in OpenAPI must answer 401 anonymously).

### 5. Ops: seed, dev runner, Docker (backend)
- **What**: `scripts/seed_demo.py` (64 classic books, generated angular covers, 5 digital copies incl. valid
  PDF + 2 EPUBs, price histories, added-dates spread over ~3.5 years), `scripts/run_dev.py`, `scripts/dev_db.py`,
  `backend/Dockerfile`, `docker-compose.yml`, `.env.example`. `pgserver` moved to the dev dependency group.
- **Proof**: `test_seed_demo.py` runs the seed against the test DB through the service layer; `run_dev.py` boot
  verified manually (`/api/v1/books` returns 64 seeded books, `/api/docs` 200). Docker files not built here
  (no Docker on this machine).
- **Note**: contract drift handled in ARCHITECTURE.md section 10 (settings shape, `started_date`, trigram SQL,
  extra endpoints). The analytics contract change (`/analytics`, dashboards) was received mid-task; it targets
  the stats/frontend agents and was not implemented here beyond keeping `BookFilters`/`build_conditions` reusable.

### Import / export, CSV import, transfer CLI (backend)
- **What**: `.codex` archive (ZIP: manifest with per-entry sha256, `books.jsonl`, `images/<sha256>`, `files/<book>/<name>`,
  settings documents in whole exports) via `POST|GET /export` (streamed, deterministic, same format for whole and
  selection); `POST /import` (streaming reader, zip-slip / bomb / version / hash guards, strict per-record validation with
  line-numbered errors, dedupe by id / barcode / normalised title+author, `skip` and `update` (never null over value, newer
  `updated_at` wins), dry run, savepoint per book + commit per batch); `POST /import/csv` (+ template) with Goodreads and
  generic adapters; `python -m booklib.transfer export|import|import-csv`. Spec: `docs/EXPORT_FORMAT.md`.
- **Why**: backup/restore/migration must be one file, safe against hostile input, and re-runnable (import twice = same state).
- **Proof**: `test_export.py`, `test_import.py` (round trip incl. image/file bytes and price history, restored library
  re-exports byte-identical, non-empty library, idempotency, merge rules, crash + rerun), `test_import_safety.py`,
  `test_import_csv.py`, `test_transfer_settings.py` (no secret ever in the bytes), `test_transfer_cli.py` (incl. subprocess),
  `test_transfer_scale.py` (300 books + 36 MB of files: export peak < 12 MiB, import < 5x the largest file via tracemalloc).
  Manual smoke against `run_dev.py` recorded in the final report of this unit.

## Frontend foundation

### Design system, shell, data layer, collection page (frontend)
- **What**: Next 16 app in `frontend/` with the angular "paper / reading room" design system (tokens, Fraunces + Geist,
  radius <= 2px, chamfers, ribbons, ledger tables, texture), restyled shadcn primitives, `components/codex` primitives
  (BookCover, Spine, PaperCard, RatingStars, RarityBadge, Ribbon, SectionHeading, EmptyState, PageShell, StatTile, ChartCard),
  motion presets, app shell (top bar, bottom nav + FAB, debounced `?q=` search, view switcher, theme toggle, auth menu,
  Ctrl/Cmd-K palette, toasts, 404/error), typed API client + zod schemas for every contract resource + TanStack hooks,
  ONE filter <-> URL codec (plus FilterGroup bridge for analytics drill-downs), login page/dialog, `RequireAuth`, the `/`
  collection (server-rendered shell, filters, sort, chips, infinite loading, multi-select + bulk bar, pluggable view registry,
  `/?book=` preview and `@modal` intercepting route, `/books/[id]`). Analytics platform foundation: schemas, hooks
  (`useAnalyticsQuery` ...), 8-colour CVD-checked chart palette + sequential/diverging ramps, `ChartCard`, mock analytics engine.
- **Why**: later waves (views, detail/reader, add wizard, edit, analytics UI, settings, import/export) plug into one stable base
  instead of each inventing styling, fetching, filters and test fixtures.
- **Deviations**: page transition is enter-only CSS (the App Router unmounts the old page synchronously); `/analytics`, `/data`,
  `/settings`, `/add/*`, `/books/[id]/{read,edit}` are `PlannedPage` stubs; `FilterGroup` JSON keys are an assumption
  (`{op, children}`) until the analytics engine's OpenAPI exists; the collection does not send analytics-only filters because
  `/books` is strict about unknown params.
- **Proof**: Vitest (client, schemas, codec, group codec, selection, auth gate, search, views, book visuals, chart tokens,
  ChartCard, mock analytics engine); Playwright smoke on Desktop Chrome 1280 / iPad gen 7 (WebKit) / Pixel 7 (38 pass, 4 device-specific
  skips); `live-contract.test.ts` parses a real backend's books, facets, providers, settings and auth with the app's schemas
  (6 pass against `run_dev.py`, 64 seeded books); `next build` passes; screenshots reviewed at 360/768/1280 in light and dark.

## Analytics platform (backend)

### Semantic layer, query engine, drill-down (backend)
- **What**: `services/analytics/` with one catalog entry per measure (25), dimension (30) and filter-only field; `POST /analytics/query`
  (nested AND/OR filters, time grains with gap filling, date presets, comparison windows, auto/custom buckets, multi-value fan-out with
  distinct totals, per-row drill filters, result cache, 5 s statement timeout), `POST /analytics/books`, `GET /analytics/catalog`.
- **Why**: every chart, dashboard, insight and agent tool must run on one engine so a new measure or dimension is added in one place;
  unknown keys answer with the valid ones (did-you-mean) so an agent can self-correct.
- **Proof**: `tests/analytics/` on a four-book library whose every aggregate is computed by hand (fan-out totals, bucket edges, week/month
  boundaries, previous period/year windows, cache invalidation on create/update/delete/upload, timeout mapping, drill filters for every
  dimension); full documentation of the language in ARCHITECTURE.md section 10.

### Insights, health, goals, legacy stats (backend)
- **What**: ranked insights (14 pure rule functions with min-sample guards), data-quality health report with completeness score,
  yearly goals with pace projection (`PUT` needs auth), `/stats/overview|top|distribution` as thin engine wrappers.
- **Why**: users should see what is interesting and what is broken without composing queries; simple clients keep their routes.
- **Proof**: rule unit tests (boundaries, thresholds, wording), HTTP tests with hand-computed libraries (score 41 for the four-book
  fixture, finished-year goal statuses), `GET /stats/*` totals; each insight's drill filter is replayed through `/analytics/books`.

### Dashboards (backend)
- **What**: `dashboards` table + CRUD/reorder/restore-defaults, 17 widget types validated against the catalog and per-type shape rules,
  five seeded built-ins (Overview, Reading, Collecting & Value, Authors & Series, Library Health; 12-15 widgets, comparison KPIs).
- **Proof**: every seeded widget query (and KPI sparkline) executes on an empty library, on the small test library and on the 64-book demo
  seed (`test_demo_dashboards.py -s` prints the numbers; e.g. 64 books, 54 Fiction, live value 3406.82, 7 books read in 12 months).
  The eyeballing found one AD-180 book turning the decade chart into 184 columns: integer series are now only gap-filled up to 120 points.
- **Smoke**: `run_dev.py --port 8021` (8000 and 8011 were taken by other processes): catalog, three queries, insights, health, dashboards,
  goals PUT/GET, stats routes all answered as documented; insights about 60 ms, health about 10 ms on the demo library.

## Metadata providers, lookup, live prices (backend)

### Providers, lookup, import, live prices
- **What**: six providers (openlibrary, googlebooks, hardcover, dnb, isbndb, amazon with own SigV4) on one `ProviderHttp` (retry/backoff,
  TTL cache, per-provider spacing, size cap, secret-free errors); `GET /lookup/barcode` (default + fallback, `all` concurrent with 8 s
  timeouts, `merged` best-of-all with `field_sources`), `GET /lookup/text` (OCR-tolerant confidence ranking), `POST /lookup/candidate/import`,
  `POST /providers/{key}/test`, `POST /books/{id}/live/refresh`, `refresh_all`, `python -m booklib.refresh_prices`, optional background loop.
- **Why**: the add-book wizard, the photo flow and MCP all need one place that turns a barcode or a cover photo into a book candidate, and
  one place that keeps live prices fresh without the UI.
- **Proof**: `tests/providers/` (about 130 tests, HTTP interface against embedded Postgres, no network): fake web with MockTransport and
  fixtures; Open Library and DNB fixtures are real captured responses (2026-12-02), Google Books keyless 429 is a real capture, the rest are
  written to the public API docs. SigV4 matches the AWS documentation example signature. Found on the way: DNB sends decomposed umlauts and
  C1 non-sorting markers (both normalised); Google Books keyless quota is 0 from shared IPs; Amazon PA-API 5 is deprecated (HTTP 403).
- **Smoke**: `run_dev.py --port 8765`: `GET /lookup/barcode/9780140449136?provider=all` returned Open Library data (title, author, 671 pages,
  cover, 8 categories, summary), Google Books failed with its real quota error, DNB answered with no record for that English edition; the
  German ISBN 9783446234130 returned matching records from Open Library and DNB (with `merged` sources); a real candidate import downloaded the
  cover through Open Library's redirect to archive.org.

## MCP server & agent API (backend)

### MCP server, agent docs, lookup hardening
- **What**: `/mcp` (streamable HTTP, stateless) and `python -m booklib.mcp_stdio` with 27 tools, 4 resources, 4 prompts; bearer-token gate over
  `api_tokens`, per-token rate limit, request size cap, structured call logs; signed export download links; `GET /llms.txt`; an OpenAPI overlay
  giving all 58 routes a real summary/description/tag plus request examples; `docs/MCP.md`. Coordinator decision applied: `GET /lookup/barcode/*`
  and `GET /lookup/text` are owner-only (provider list/status stay public).
- **Why**: agents should drive the library (catalogue a pile of ISBNs, tag, ask questions, tidy) through the same services as the web app, with
  errors that tell them what to do next and guards that keep a leaked or runaway client harmless.
- **Proof**: `backend/tests/mcp/` (SDK client over HTTP and stdio, embedded Postgres, fake provider web). Found by the tests: `next_offset: null`
  vanished with the compact encoding (now documented as absent), `merge_tags` kept case-variant duplicates within one call, and requiring the same
  first author made providers that romanise names differently look ambiguous (titles only now).
- **Smoke**: own pgserver data dir and port 8913 (not the shared ones): SDK over HTTP and over stdio listed 27 tools, added 9780140449136 through
  the real Open Library (cover via archive.org), reported the repeat as `duplicate`, ran `analytics_query`, rejected `bookz` with a "did you mean
  'books'" message plus examples, previewed and confirmed a delete; no token gave a JSON-RPC 401 and the REST lookup answered 401 without login.

## Collection views (frontend)

### Shelf, Library and List views, view switching
- **What**: the three views behind `views/registry.ts` (contract unchanged). **Shelf**: spines on walnut shelves with per-book CSS perspective
  (hover pulls a book forward and turns it, neighbours shift, peek card), grouping with brass plates (author / category / series / status),
  touch tap-to-peek then open, roving keyboard focus. **Library**: poster grid S/M/L with pointer tilt, glare, foil sheen and page-thickness
  edges (CSS custom properties written per frame, no React re-render), badges, collapsible snap-scrolling rails (arrows, mouse drag),
  optional featured banner over a blurred spine-colour wash. **List**: ledger on TanStack Table v9 with every book field offered as a column,
  picker (show/hide, drag or arrow-button reordering), resize by pointer or keyboard, server-side sort through `?sort=`, three row densities,
  zebra rules, cover thumbnails, stars, tag chips, currency/date formatting, checkbox + shift-range selection, row keyboard navigation,
  pinned checkbox + title and a sticky heading that mirrors sideways scroll on tablets, cards below 768px, CSV export of the visible
  columns; the column set is saved to `settings.ui.columns` when signed in and to localStorage always (widths/density: this device only).
  Switcher: tooltips with shortcut keys, keys 1/2/3 when not typing, each view remembers its scroll position.
- **Why**: the views are what the owner looks at all day; each had to feel physical (shelf, posters) or precise (ledger) and stay smooth
  with thousands of books, so all three are window-virtualised (`useWindowVirtualizer`, rails and cards use their own virtualisers).
- **Deviations**: (1) `BookSummary` now also carries series, created_at, publisher, language, condition, signed/first-edition flags and buy/live
  price (backend schema + zod + mock) so views need no request per book; columns that only exist on the full book (ISBN-10, summary, notes,
  location, dates, live source...) are fetched only for the rows on screen and only while such a column is shown. (2) `lib/book-columns.ts`
  (shared with Settings) lists all 42 fields instead of 14. (3) The preview morph (`layoutId`) exists for posters, not for shelf spines or table
  rows. (4) Infinite loading stays the page's sentinel; views do not call `onEndReached`. (5) Smoke test relaxed: a virtualised view does not mount
  every book, and below 768px the list is cards, not a table. (6) The `?view=list` default columns and server default are unchanged.
- **Proof**: 151 Vitest cases for collection/hooks/fixtures (packers, grouping, roving focus, column reducer and persistence resolution,
  CSV, sort, row keys, pinned columns, shortcuts, hero, `useColumnConfig` device-vs-account, picker, heading row); Playwright
  `collection-views.spec.ts` + smoke on desktop 1280 / iPad gen 7 / Pixel 7: 77 passed, 16 skipped by design, 3 failed in
  `navigates with the primary navigation` (analytics heading text, not this work). 2,000-book fixture (`MOCK_BOOKS=2000`), production build,
  headless Chromium, 70px scroll per frame over 240 frames: list 17.1ms average (p95 16.8), library 20.0 (p95 33.4), shelf 29.5 (p95 50);
  DOM stays under 3.6k nodes while scrolling 50,000 to 128,000px pages (list 25 rows mounted, library 48 posters, shelf 78 spines).
  Screenshots reviewed at 360/768/1280/1920, light and dark, including hover, selection, picker and the preview morph.
- **Open**: shelf frames are raster-bound (many 3D layers; about 7ms of main-thread work per frame, the rest is software rasterisation in
  headless Chromium) and were not measured on a GPU; with the OS reduced-motion setting the motion library prints a dev-only console notice
  (fix belongs in `Providers`: `<MotionConfig reducedMotion="user">`).

### Owner-reported fixes: shelf boards, selection outline, sticky banner, vanishing covers
- **What**: (1) **Shelf**: the cover and back boards of books are now visible. The shelf is a scene whose vanishing point is the middle
  of the shelf (`shelf/faces.ts`, pure and unit tested): books left of it show their front cover board (the cover art, foreshortened),
  books right of it their back board (foil frame, blurb lines, barcode label), books in the middle neither, and the pulled-out book still
  swings out as a real box with both boards. Spines used to stand 2px apart, so a neighbour nearer the middle hid everything but the top
  face, and the boards were mounted only for the hovered book; the packer now opens each gap to what the board shows there (2px in the
  middle, up to `12px * scale` at the ends). A resting board is a flat strip painted into the spine's own layer, cut to the trapezoid its
  edges have toward the vanishing point (`clip-path`), the cover squeezed into it; a real 3D face per book cost a compositor layer each.
  (2) **Selection outline**: the ring and the check badge are now inside the transform of the thing they mark: in the library an element
  with exactly the cover's box in the cover's plane inside `.cx-card` (frame drawn by its `::after`), on the shelf a child of `.cx-box`
  in the spine's plane, so they lift, scale, tilt, lean and swing out with the book. A click that only toggles selection no longer
  flattens the poster (that reset is for the preview morph). (3) **Featured banner** (library): sticky under the top bar at its measured
  height (`--cx-header`, ResizeObserver), folds to a one-row 4rem bar (small cover, title, author, Open) once pinned, expands at the top;
  the height it gives up becomes bottom margin so the posters below never move; IntersectionObserver on a sentinel, no scroll listener;
  z-index 30 (top bar 40, menus and dialogs above). (4) **Covers vanishing in the smart rails**: the rails repeat a book (reading,
  recent, unread, top rated, category) and every poster gave its cover `layoutId="cover-<id>"`; two mounted covers with one id make
  motion cross-fade them into each other and leave the later ones at opacity 0 with the image loaded (art gone; badges and text stay).
  Only the poster that is clicked to open the preview owns the id now (`BookCover` `layoutId={null}` = animatable, unshared). Also:
  a cover that failed before hydration is detected, a failed thumbnail is retried twice with growing pauses, then the typographic
  cover shows; the state is keyed by cover id.
- **Why**: owner screenshots and notes: "front and back of some books is not visible", "border of the selection doesn't fit the book anymore
  when I hover", the banner scrolled away, "sometimes when scrolling, the book covers don't show anymore".
- **Interpretation of the shelf report**: real perspective seen from the middle of the shelf. The front board is the book's right-hand
  face (spine-out, the cover is on the right), so the left half shows covers and the right half backs, widening with the distance.
  Boards are visible between spines because the packer leaves room for them; a neighbour still hides the rest, as on a real shelf.
- **Proof**: Vitest: `faces.test.ts` (17 cases: side by offset from the vanishing point, projected width `d*s/(P+s)`, view angle, gap
  growth and cap, trapezoid edges) and a packer case. Playwright on desktop / iPad gen 7 / Pixel 7: `collection-3d.spec.ts` (face elements
  exist with width > 3px per side, none in the middle, gaps, ring box within 1px of the spine/cover on every frame of a 500ms hover, badge
  stays on its corner / above the spine, leaning book), `library-banner.spec.ts` (after a 1500px scroll the banner is <= 80px tall and
  within 2px of the top bar; expands back; no overlap with the first row or bottom nav; Open works from the compact bar; grid and
  rails), `library-covers.spec.ts` (every loaded cover visible and every on-screen cover loaded after fast scrolling at 4x CPU throttle in
  rails, grid, shelf, list; a book in two rails shows both; retry then fallback; recovery after a 503). The cover test and the two-rails
  case failed on the old code (8 loaded covers at opacity 0). Real backend, 64 demo books, 4x throttle: 14 of 58 posters hidden before,
  0 of 58 after (grid 0 of 36); 120 concurrent thumbnail requests all answered 200, so the backend was not involved. Shelf frame time,
  production build, 2,000 books, 240 frames at 70px, interleaved runs against the commit before these changes: 24.9ms average before, 25.4ms
  after (+2%); before the strip change a real 3D face per book measured +30%, and the old `mix-blend-mode: multiply` on every top face
  was dropped (no visible difference). Screenshots reviewed at 1440, 768 and 390, light and dark, including selected + hovered library
  and shelf, and the banner at the top and scrolled.
- **Test setup**: specs that need a full shelf or a long page (`collection-3d`, `library-banner`, `library-covers`) run against a second
  app + mock pair that Playwright now starts beside the usual one (`E2E_WEB_PORT+1`, `E2E_MOCK_PORT+1`, `MOCK_BOOKS=64`;
  `e2e/support/big-library.ts`): the server-rendered first page cannot be faked from the browser, so a page route left the page with the
  12 fixture books. The other specs still use the 12-book mock.
- **Open**: the strip is a 2D approximation of the board (edges exact toward the vanishing point, the art skewed along its centre line),
  not a textured 3D plane; boards are visible only where the packer leaves a gap, so the shelf holds about 15% fewer books per row than
  before. The shared-element morph starts from the poster that was clicked; a book duplicated in another rail is not morphed from.
  Frame times are headless software rendering, not a GPU.

### Shelf follow-up: resting boards that were wrong (owner: "missing backs", "3D books not correct when not hovered")
- **What**: root causes, found on the demo library (all 64 books, every grouping, 1440 and 390, light and dark): (1) the resting board strip reused the class `cx-board`, which the shelf plank
  already owns (`inset-inline: 0; bottom: 0; z-index: 1`), so a back strip (`right: 100%`) was over-constrained by `left: 0` and drawn over the leftmost pixels of the spine instead of beside it: the
  backs were "missing" on every book right of the middle (the hover state uses the real 3D face, hence "always correct"); the strip is now `cx-strip`. (2) next to the middle of the shelf the strip had
  a 2-3 px minimum width while its edges run to the vanishing point, so a book 20-60 px from the middle got a sliver climbing up to 70 px above its spine (the spikes over the neighbours); a strip is now
  never wider than the board really projects (`distance * s / (P + s)`) and is absent where that is under 2 px. (3) the top face and the board used the full cover width as depth, so a 305 mm
  picture book or any book near the shelf ends swung a slab of page edge 60-80 px toward the middle; resting books are now drawn at most `REST_DEPTH_MAX` = 120 px deep (top face, board, and the gaps the
  packer opens), the pulled-out book still turns to its full depth (the top face grows to it with a 0.2 s transition). (4) the bookend stood 30 px away from the leaning book (placed for the book's
  full height, not for where the 150 px plate meets the lean line) and a leaning book kept the upright shadow it throws on the wall (a dark rectangle beside it). Back strips under 6 px show only
  the foil frame (blurb lines and barcode at 3 px just shimmered).
- **Proof**: `faces.test.ts` (width never above the projected width, rise bounded, depth cap); `collection-3d.spec.ts` "every resting book is drawn sanely": all 64 books, shelved by none / author /
  category / series / status, walking the virtualised shelves and checking every mounted book on desktop, iPad and Pixel 7: side by half of the shelf, strip beside (not over) the spine, no strip
  taller than 1.06 x its spine or rising more than 6% above it, front board for every book 75 px left of the middle and back board for every book 75 px right of it, top face height and reach, bookend
  within 6 px of the leaning book; it fails on the old class collision ("back strip overlaps the spine" for every right-half book). Screenshots reviewed on the real backend data (1440 dark none,
  1440 light author, 390 dark category, 390 light status, leaning book at 1440 light and dark, before and after crops).
- **Not re-measured**: the shelf frame time (the change removes work: shallower top faces, thinner back strips); boards within 20-75 px of the middle are still absent or a 2-3 px line (that is what the
  geometry gives there).

## Settings, import/export, bulk actions (frontend)

### Settings, Data (import/export/backup), bulk bar, first-run setup
- **What**: `/settings` with URL tabs (Providers with drag/keyboard reorder, rules and write-only credential forms generated from `config_schema`;
  Library; Appearance; Security; API & MCP with one-time token reveal and a connect guide whose snippets and connection test use this site's own
  origin and `docs/MCP.md`'s tool names). `/data` with Export (whole or selection by hand-off, `?ids=` or a searchable picker, size estimate,
  streamed download with progress and a manifest summary), Import (`.codex` and CSV through one wizard: mandatory dry run, covers read from the
  archive client-side, downloadable issue report), Backup (one click plus CLI commands). The collection bulk bar now tags, exports and deletes
  (typed `DELETE` above 10). First-run setup reuses the password field with a strength hint and per-field errors.
- **Why**: the owner needs to configure providers and API access without touching the database or env files, and must be able to get data out
  and back in safely (nothing changes until a preview has been seen; secrets never leave the server or reappear in the UI).
- **Proof**: Vitest for every pure rule (provider gates, config form, snippets, import flow reducer, ZIP reader and manifest, export estimate,
  bulk policy) plus Testing Library tests for the token reveal (plaintext absent from DOM, web storage and TanStack caches once the dialog
  closes), credential form (never echoes a secret, sends only changes), import wizard (no confirm before a preview, option change discards it),
  export panel, bulk dialogs and first-run setup. `npm run e2e:live` runs 39 cases (13 settings/data/bulk x 3 form factors, 38 pass, the
  phone-only skip is the list-checkbox bulk test) and 30 layout checks against TWO real backends (A seeded, B empty): export a selection from A,
  dry-run into B (B unchanged), import (titles, tags and counts match), import again (no-op); whole-library backup restores into B; CSV via the
  downloaded template; provider default rules against the real 422 `default_required`; token create/use/revoke with the real bearer gate and the
  real `/mcp` handshake through the Next proxy.
- **Found on the way**: the tests caught three real bugs: the credential form saved with a required secret missing (validation was display-only),
  the one-time plaintext token stayed in the mutation cache for five minutes (`gcTime: 0` now), and the API & MCP tab overflowed phones by 470px
  (grid tracks sized to the code blocks; `grid-cols-1` on stacked grids). Backend facts confirmed with curl: import options are multipart
  form fields, `POST /providers/{key}/test` answers `{ok, message}`, token plaintext is returned once.
- **Notes**: cookies are per host, not per port, so the two live-e2e UIs use `localhost` and `127.0.0.1`; Playwright's default `test-results/` is
  wiped by any other run in this repo, so the live config writes to `.live-e2e/results`.

### Opened book: preview, detail page and reader
- **What**: (1) **Preview** (`features/book/book-preview.tsx`, same `{ bookId }` prop): dialog from 640px, bottom drawer with swipe-down on phones, tilt cover that shares `layoutId` with the poster, facts, chips, expandable summary, Open details / Read online (only with a readable copy) / Edit / Delete (owner, with confirm) / copy link, previous and next book through arrow keys (capture phase) and swipe, shareable `?book=` and `/books/<id>` URLs. (2) **Detail** `/books/[id]`: immersive hero, sections ordered by relevance (`planSections`), anchor nav, sticky mini-header, phone collapse, count-ups, price-history chart, EAN-13 barcode, owner-only rating/upload/refresh/remove, related books from author, tag and series pools, print CSS. (3) **Reader** `/books/[id]/read`: an open physical book (cover opening intro, spreads on wide screens and single page below, 3D page turn by drag, keys or edge click, ribbon, page edges), TXT, Markdown, EPUB and PDF sources behind one `DocumentSource` contract, contents, search, bookmarks, typography (size, face, line height, margins), paper / sepia / night themes, progress bar with scrubbing, position memory per file, fullscreen, file chooser for multi-copy books, download card for unsupported kinds.
- **Why**: opening a book is the moment the collection pays off, so it has to feel like holding it, and reading must work for the formats actually stored.
- **Deviations**: (1) EPUB uses epubjs only as a parser; pages are laid out by our own CSS-column paginator and anchored by chapter plus fraction (not epubjs `Rendition` / CFI), which is what lets spreads, turns and search highlighting work the same for every format. (2) pdf.js worker, cmaps, fonts and wasm are copied into git-ignored `public/pdfjs` by `scripts/prepare-pdfjs.mjs` (postinstall and prebuild). `package.json` had two `prebuild` keys (OCR and pdf.js); merged into one that runs both. (3) `eslint.config.mjs` now ignores `public/pdfjs` and `public/ocr` (vendored bundles). (4) Series siblings come from pool queries, not a dedicated endpoint. (5) EPUB internal links are mouse-only. (6) Reader chrome hides while reading; a pointer move or tap brings it back.
- **Proof**: Vitest for the pure logic (spread, turn, paginator, text model, EPUB html/pages, PDF text, price, barcode, related, swipe, sections, tilt, time, count-up) and for components (section frame, facts, files, reader states): 878 passing in the whole repo. Playwright `e2e/book.spec.ts` (12 specs: preview open/step/close, Read online only when readable, owner confirm, detail deep link and owner controls, reader TXT keyboard turn plus position restore, MD, EPUB contents, PDF canvas, copy chooser, close) passes on desktop, tablet and mobile projects. `typecheck`, `lint`, `test`, `build` green. Production build served with `next start` against the real backend: PDF renders on canvas through the worker, EPUB paginates. Screenshots reviewed: reader 360 / 390 / 1280 / 1920 (light, night), preview 768 and 1280, detail 390 / 1280 / 1920 (light, dark).
- **Bundles** (first-load JS, uncompressed / gzip): `/books/[id]` 1260 KB / 405 KB, `/books/[id]/read` 1261 KB / 406 KB, preview route 1248 KB / 402 KB, against 1177 KB / 376 KB for `/login` (the shared baseline). epubjs (486 KB / 141 KB gz), pdf.js (437 KB / 130 KB gz) and Recharts (270 KB / 77 KB gz) are separate dynamic chunks, loaded only when a book of that kind is opened or the market chart is shown; none is in any route's first load.
- **Open**: EPUB links by keyboard; reader tested with the headless Chromium only (no touch hardware); the preview Dialog on 768px is a wide sheet rather than a narrower card.

## Analytics platform (frontend)

### `/analytics`: dashboards, Explorer, Health, Insights, Goals, edit mode
- **What**: (1) **Frame**: left rail from 1024px, tab strip plus sheet below; routes `/analytics`, `/analytics/[dashboardId]` (slug or id; the seed
  "health" dashboard uses its id because `/analytics/health` is the Health page), `/explore`, `/health`, `/insights`, `/goals`; filter, range, compare,
  cross-filters and the focused widget live in the URL. (2) **Dashboards** render the API's widget definitions on a 12-column grid (2 columns on
  phones, 6 on tablets): KPI with delta and sparkline, bar/column (stacked, grouped, top-N with "Other"), line/area (gap-free), pie/donut,
  treemap, scatter, heatmap and calendar heatmap, histogram, radar, sortable table, pivot with conditional shading, leaderboard with covers, insight cards, text.
  Hand-built SVG/HTML on d3 scales; one palette, direct labels, a table view for every chart, focusable marks with arrow-key roving, staggered
  reduced-motion-aware entrances, skeleton/empty/error/"all clear" states. (3) **Filtering**: nested AND/OR rule builder with value suggestions,
  date presets and custom window, compare toggle, chips, click-to-cross-filter, mark menu, drill-down sheet (covers, paging, "Open in collection"
  when the collection URL can express the filter). (4) **Edit mode** (owner): draft with undo/redo, debounced autosave (one PUT in flight, retry),
  pointer drag and resize with a drop ghost, arrow-key nudge and Alt+arrow resize, touch/phone layout menu, widget gallery (17 types), configure
  sheet (the Explorer builder plus live preview), dashboard settings (stored filter, default range), manage dashboards (templates, duplicate,
  reorder, delete, restore starters). (5) **Explorer**: measures, group-by (2), split, filters, grain, sort, limit, compare, smart chart choice and
  switcher, raw rows with CSV, copyable query JSON, PNG/SVG, "Save to dashboard", URL state, undo/redo. (6) **Health** (gauge, severity-sorted checks,
  examples, "Fix these N books" drill sheet, all-clear), **Insights** (kind filter in the URL), **Goals** (rings, pace, projection, owner edit
  dialog). (7) **Command palette**: "analytics: pages by decade", "top 10 authors", "spend by year" open the matching Explorer URL.
- **Why**: one query endpoint feeds everything, so every screen is a different `AnalyticsQuery`; keeping marks, tables, exports and the
  drill-down on the same result means a number can always be traced to the books behind it.
- **Contract notes** (real engine): dashboard `global_filter`/`date_range` are merged client-side (the engine ignores them), `drill` carries mark rules
  only (the widget filter and range are added in `model/drill.ts`), gap filling is on by default, dashboards are fetched by UUID (slug resolved from the
  list), pies over multi-value dimensions can sum past the total (fan-out; labelled by count, not percent of total), 422 `invalid_query` and 504
  `query_timeout` get their own messages, goals PUT needs auth. Library Health on a clean library says "All clear" instead of drawing empty charts.
- **Deviations**: (1) `has_cover = false`, `pages is null` and similar issue filters cannot be expressed in the collection URL, so Health's "Fix these N books"
  opens the drill sheet (a list linking to each book) and offers "Open in collection" only when possible; duplicates/barcode clashes have no filter and say so.
  (2) Shared side sheets: `ui/sheet.tsx` caps width with `data-[side=right]:sm:max-w-sm`, which outranks a plain `sm:max-w-*`; our sheets pass the
  `data-[side=...]` variants. (3) Smallest edits to shared files: one import and one line in `command-palette.tsx`, an `enabled` option on `useAnalyticsCatalog`.
  (4) Modals that navigate wait 350ms for the sheet behind them to close (a route that streams in while the page is still inert hydrates against HTML without
  those attributes).
- **Proof**: 157 Vitest cases for the pure layers (query merging, cross-filters, drill scope, grid layout, edit operations, saver, templates/gallery, health,
  goals, insights, intent parser, explorer state, tables/pivot, formats). Playwright `e2e/analytics.spec.ts`: 69 cases on desktop 1280, iPad gen 7 and Pixel 7
  (open every seed dashboard, health page, global filter, range preset, cross-filter, drill sheet, table view, Explorer query + save to dashboard, palette query,
  edit-mode drag and resize persisting across a reload (menu steps on touch layouts), add/undo/redo/delete, create from template, reorder, delete, Health
  fix list, insights filter, goals edit, nav adaptation, no horizontal scroll) all pass. Verified visually against the mock and a real backend (64 books), light and
  dark, 360/390/768/1280, no console errors or warnings. `typecheck`, `lint`, `test`, `build` green.
- **Bundles** (gzip, from the production build's per-route chunk lists): root layout shared by every route about 246 kB; `/analytics/health`, `/insights`, `/goals`
  add 13 to 19 kB; `/analytics/explore` adds 72 kB; dashboards add 77 kB (charts, d3 scales, grid); edit mode is a separate chunk of about 11 kB loaded on first use
  (`next/dynamic`, the builder and gallery are shared with the Explorer chunk); for comparison the collection route adds 88 kB. Charts are not in the root layout.
- **Open**: Insights show the engine's raw `value` without a unit (the contract has none); drag and resize were exercised with a mouse, touch editing uses the layout menu
  (steps), not finger drags; the in-page edit flow was verified signed in against the mock, not against the real backend's auth (needs a password the demo library does not share).

### `/add`, `/add/barcode`, `/add/photo`, `/add/manual`, `/books/[id]/edit`: adding and editing books
- **What**: (1) **Chooser and wizard**: three angular cards; a shared `WizardShell` (animated steps, progress, Back, focus moves to the step heading, URL holds
  the step, so reload and the browser Back button work); the mobile + sheet and the FAB reach the same routes; all owner-only (visitors go to `/login?next=`).
  (2) **Barcode**: live ZXing scanner (rear camera, torch, tap to focus, scan line, vibrate/beep, rotation retry), typed/pasted ISBN with live check digit,
  keyboard-wedge scanners, batch mode with a tray, and a warm camera for "Scan the next one". Fallbacks for denied permission, insecure context, no camera
  (says HTTPS/localhost is required). Result: default provider first, chips for `provider=all`, side-by-side compare with differing fields marked, take-all or
  cherry-pick with provenance badges (`merged` and `field_sources`), failed providers shown calmly, duplicate warning with an explicit "add anyway".
  (3) **Photo**: capture by `<input capture>`, live camera with a framing guide, or upload; tesseract.js 7 in a Web Worker (eng+deu, lazy, progress, cancel;
  downscale, grayscale, contrast); a tested heuristic guesses title (biggest type) and author (name-like line), lines can be tapped into either field;
  `GET /lookup/text` candidates with covers and a strength label; "none of these" continues by hand; the photo is offered as the cover.
  (4) **Shared form** (`features/book-form`): react-hook-form + zod; General, Collector, Live (read only), Cover and media, Digital copy, Dimensions; sticky action
  bar; unsaved-changes guard (links, Back, reload); 422 errors under their fields; localStorage draft for new books; edit sends a PATCH of only the changed
  fields; cover and file management; delete behind a confirm. (5) **Uploads**: progress, size pre-check, retry and cancel.
- **Why**: the quickest add is a barcode in a shop with one hand, so the camera path has to feel instant and never dead-end: every failure (no camera, no hit,
  provider quota, wrong OCR) leaves a next step, and everything typed or picked survives a step change because it lives above the animated step.
- **Contract notes** (real backend, checked on port 8630 with the Open Library, Google Books and DNB providers): `merged` and `field_sources` drive the compare
  view; a failed provider (Open Library timeout, Google quota 429) is data, never an error, and a lookup where nothing answered says "No answer yet" with Try
  again, not "No provider knows"; a duplicate barcode answers `duplicate_book_id` on lookup and 409 `barcode_exists` on save (handled with a link to the copy);
  422 uses `details.errors`; `/lookup/text` without a provider falls back until one hits; lookups need the owner session and a 401 opens the login dialog.
- **Deviations**: (1) The live price cannot be set by hand: `BookCreate` forbids `live_*`, so the Live section is read only. (2) A camera Playwright project
  (`e2e-camera`, Chromium fake-device flags and a generated Y4M of an EAN-13) was added to the shared `playwright.config.ts`. (3) My commit of `package.json`
  carried two other agents' uncommitted script lines (shared file, unavoidable). (4) The wizard Back button on the review step does not trigger the unsaved guard
  (links, browser Back and reload do). (5) OCR assets are copied into `public/ocr` by `scripts/prepare-ocr.mjs`; the language data is fetched from jsdelivr on
  install (best effort) and tesseract falls back to its CDN when missing.
- **Proof**: Vitest for the pure layers (title/author heuristic, match ranking, image prep, batch store, wizard routes, ISBN, form model and diff, upload) and real
  ZXing on generated EAN-13 PNGs. Playwright on desktop, Pixel 7 and iPad (WebKit): barcode (compare, cherry-pick, duplicate, bad checksum, failed providers,
  batch, no camera), photo through real OCR of a generated cover with tap-assign and "none of these", manual with a cover upload, 422 under the field, draft restore,
  edit sending one field, cover replace, delete, unsaved guard, five auth redirects and the mobile sheet; `e2e-camera` reads a barcode from Chromium's fake
  camera, keeps batch scanning without queueing a repeat, keeps the scanner warm on Back, and takes a live photo. Real backend (8630): DNB hit, save, duplicate
  warning and PATCH edit verified by hand in the browser; visually checked at 360/390/768/1280/1920, light and dark, no console errors or warnings.
  `typecheck`, `lint`, `test`, `build` green.
- **Not verified**: a physical phone (real rear-camera autofocus, torch, haptics, iOS Safari getUserMedia, barcodes under shop lighting); the fake camera proves the
  getUserMedia to ZXing chain, not optics. A cover imported from a provider URL was only exercised against the mock (the DNB hit had no cover).
- **Open**: no component-level tests for the scanner view and compare panel (covered by e2e instead); Open Library timed out at 8 s from this machine, so a
  slow provider makes the first result wait for it.

### Page chrome: scrollbar, popup flicker, preview entrance
- **What**: (1) `html { scrollbar-gutter: stable }`: the layout width no longer depends on whether a page scrolls. (2) A square brass scrollbar for the whole app
  (`globals.css`, "SCROLLBARS"): 12px, hairline track, brass thumb, `brass-text` on hover, darker/lighter again while dragged, light and dark through the tokens;
  `::-webkit-scrollbar*` for Blink/WebKit with a fine pointer, `scrollbar-color` for Firefox (behind `@supports not selector(::-webkit-scrollbar)`) and for touch
  (colour only, native overlay bars kept). The command palette and combobox lists no longer hide their bar; `ScrollArea`'s thumb is square brass too.
  (3) Popup flicker: `DialogOverlay` and `DialogContent` now exit on the same 150 ms clock and hold their last frame (`data-closed:fill-mode-forwards`, also added to
  alert dialog, popover, dropdown, select, combobox, context menu, menubar, hover card and tooltip). The book preview closes in two steps (play the exit, then update
  the URL). (4) The preview's horizontal bar: the scrolling dialog (and the drawer body) clip `overflow-x`.
- **Why (root causes)**: (1) the root scrollbar steals ~15px only on tall pages, so the centred top bar moved 7.5px between `/` (1265px wide) and `/settings` (1280px).
  base-ui's scroll lock already switches to `scrollbar-gutter: stable` while a modal is open, so locking never shifted the page and there are no padding-right hacks to
  neutralise; the gutter is now simply always on. (3) The overlay faded out in 100 ms but the dialog in 150 ms, and a CSS animation without `fill-mode` snaps back to its
  base style when it ends: base-ui keeps both mounted until the slower one finishes, so the backdrop (dim plus blur) went 0.02 to 1.0 opacity for about 70 ms before
  disappearing. That is the flash on Manage dashboards and every other `Dialog`. The preview was worse: the host unmounted it when the URL lost `?book=`, so it vanished in
  one frame after a 130 ms main-thread stall (route change re-rendering the list). (4) `PreviewBody` slides in 28px with a transform inside a `overflow-y-auto` box, which
  computes `overflow-x: auto`; transformed children count as scrollable overflow, so a 15px horizontal bar showed for about 280 ms (scrollWidth 788 vs clientWidth 766).
- **Proof**: `e2e/chrome-layout.spec.ts` on desktop, iPad (WebKit) and Pixel 7, using a per-frame rAF probe (`e2e/support/frame-probe.ts`): top bar x/width identical on `/`,
  `/analytics`, `/settings`, `/data`, `/add` and with the same page tall and short; zero drift across open and close of a modal; no padding/width hack left on body;
  overlay opacity never rises while closing and an exit is visible; no horizontal bar or document overflow in the first 700 ms of the preview, Manage dashboards, delete
  confirm, command palette, token dialog, owner menu. A pixel test reads the real scrollbar from a screenshot: thumb is exactly the `--brass` colour in both themes and its
  corner columns are as tall as its middle (square). Before the fix: header 1265 vs 1280, overlay 0.075 to 1, 15px bars; after: 0 / none / none.
- **Not verified**: Firefox and Safari desktop scrollbars (no engine here; the Firefox path is the standard `scrollbar-color`, the Safari path the same pseudo-elements as Blink).
  Headless Chromium hides scrollbars by default; the spec turns them back on.

### Owner-reported fixes: star rating, default view, analytics hover
- **What**: (1) **Stars** (`RatingStars`, pure rules in `rating-model.ts`): each star's own box decides the value (left half x.5, right half x.0), a click sets exactly that value, no
  toggle-to-clear, an explicit "Clear" button (`onClear`) on the detail page and the edit form, `role=slider` with `aria-valuemin/max/now/valuetext` ("4.5 out of 5"), arrows
  +-0.5, Page keys +-1, Home 0, End 5, tap works without hover. New: hover previews the value live (solid = what stays, lighter = what a click adds, faint ghost = what it
  removes, number shows the preview), springy scale with a left-to-right stagger, glow + sparkle on the hovered star, pop + ring on commit, shine sweep on change; all of it
  transform/opacity only and switched off by `prefers-reduced-motion` and the Appearance override (`useMotionAllowed` reads `MotionConfig`, which the plain
  `useReducedMotion` does not). Rating edits are optimistic (`useRateBook`). Read-only stars are untouched. (2) **Default view**: the three cards save on click (optimistic,
  rollback + error toast, toast "Default view: Shelf saved"), also set this device's remembered view, and the collection now really honours the setting: `?view=` >
  this device's choice > account default (public `GET /settings`, prefetched on the server so a fresh device's first paint is already right) > fallback. (3) **Analytics
  hover**: the tooltip is a portal (`position: fixed`, `transform`, `pointer-events: none`), chart sizes are `floor(real box)`, horizontal bars never scroll sideways,
  widget bodies `overflow-clip`, and the hint reads "Click to filter · Shift-click for actions".
- **Why**: (1) the pointer was measured against the whole control (stars + gaps + number label), so with the label shown the left half of star 5 gave 4.0 and 5.0 was out of
  reach from 4.5. (2) The cards only edited a draft that needed the Save button, and nothing in the collection read `ui.default_view` (a hard-coded "library" won), so it looked
  dead. The top-bar switcher itself was fine (mock and live, with a filter active, after another page, after a preview). (3) The old tooltip sat inside the chart box and moved with
  `left/top` (every pointer move was a layout shift), was squeezed to the room left of its anchor (the hint wrapped down to a lone "more") and could add scrollable overflow;
  separately `clientHeight` rounds half up, so in an auto-height card of 385.5px the chart became 386px, the card grew, rounded up again, forever (+6px/s at rest, WebKit at tablet width).
- **Proof**: `e2e/rating-stars.spec.ts` (before: with 4.5 set, the left half of star 5 gave 4.0; after: all 10 half-steps reachable from every value, keyboard, touch tap, hover
  preview, no layout movement, effects absent under reduced motion; 23 passed on desktop/tablet/mobile), `rating-model.test.ts` (10 pure cases),
  `e2e/default-view.spec.ts` (10 cases x 3 projects; 5 failed before) and `e2e-live/default-view.spec.ts` (real backend, SSR HTML of a brand-new visitor already in the default
  view), `e2e/analytics-hover.spec.ts` (every widget of four dashboards x 3 projects, 1,000-1,450 pointer moves and 2,000-2,800 frames each, per-frame scrollbar/size sampler
  plus `layout-shift` entries; before: 0.003-0.35 shift per widget with up to 175 entries and 208 size changes in 213 frames on tablet, after: 0 toggles, 0 size changes, shift 0.0000),
  plus live variants in `e2e-live/rating-and-hover.spec.ts`. Screenshots reviewed (stars rest/hover up/hover down/commit, light and dark, 2x; Settings cards; bar tooltip).
- **Not reproduced**: a scrollbar actually appearing and vanishing under the pointer. Not seen in the mock or the demo data at 1280/810/412px (the sampler watches the chart, the card
  and every ancestor); the layout-shift storm and the tablet growth loop are what could be reproduced. The tooltip cannot add overflow any more either way. Not verified: real touch hardware for the stars.

### Book dimensions end to end, and a shelf drawn from them
- **What**: `books.dimensions` (jsonb `{height_mm, width_mm, thickness_mm}`, all nullable) already existed, so there is no new migration: one decision, one place. Added what was missing around it.
  `providers/dimensions.py` is the single parser for provider text ("23.5 x 15 x 3.2 cm", inches, "235 mm", German commas) and feeds Google Books, Open Library, ISBNdb and DNB; the candidate merge
  treats `dimensions` as one field group so two editions' measurements are never mixed. MCP tools take and return flat `height_mm`/`width_mm`/`thickness_mm`; CSV export/import has size columns
  (cm in the cell, mm in the data) and the `.codex` round trip is pinned down at 0.1 mm. API range is (0, 1000] mm. Frontend: `lib/dimensions.ts` (format/parse/validate, round trip at 0.1 mm),
  a per-device cm/in preference (`useLengthUnit`, localStorage, default inches only for en-US), a Dimensions section in the add and edit forms (unit switch, presets, errors in the unit being typed),
  display in the detail "About" facts, the preview, the list "Size" column and the scan wizard (compare, review, preview). Demo data got believable sizes per format with seven books left unmeasured.
  Shelf: `shelf/dimensions.ts` (`shelfSize`) turns millimetres into spine height, spine width (thickness) and cover board width (`depth`) at ONE px-per-mm scale chosen by `scaleForWidth`;
  missing axes are estimated (binding, page count, 2:3 cover) and flagged `estimated`.
- **Why**: a shelf where a pocket paperback and a folio are the same height is a picture, not a collection; and the numbers had no reliable way in (providers, forms, CSV).
- **Deviation**: the unit preference is per device, not a server setting; no sortable per-axis list columns (server sort keys are fixed, the one "Size" column shows cm); the form accepts
  0.1-1000 mm. Hardcover provides no dimensions. No analytics widget for size.
- **Proof**: `tests/providers/test_dimensions.py` (parser table, red first), `test_candidate_dimensions.py`, `test_dimensions_transfer.py`, MCP/CRUD/CSV/seed additions; vitest for the model,
  hook, form section (cm/in typing, half-typed decimals, switch, presets, errors), detail/key facts, list column, scan carry-through, `dimensions.ts`/`pack.ts`; `e2e/shelf-sizes.spec.ts`
  (height and spine proportional to mm at one scale for every measured book, tallest/shortest ratio equals the real ratio, unmeasured books stand at a believable estimate) and
  `e2e/add-manual-edit.spec.ts` (edit in cm, switch to in, PATCH carries millimetres). Live: migrated two scratch Postgres databases with Alembic, created a book with
  241.3 x 160 x 32.5 mm over HTTP, read it back, exported it, imported the `.codex` into the second database and got the same numbers; a negative height is a 422. Screenshots reviewed:
  shelf at 1440 light/dark and 390, edit form (Dimensions open, inches), detail page.
- **Not verified**: real provider responses (parsers are tested on recorded-shaped strings only); real touch hardware.

### One themed Select instead of the browser's dropdown
- **What**: the owner saw the OS/browser list (light-blue highlight) on the analytics "Compare: as designed" picker. Every `<select>` in the app (15 call sites, some rendered several times: analytics Compare, query builder, rule builder and Save to dashboard;
  the book form's Binding, Rarity, Condition and Reading status; Settings currency and locale; the CSV import's file format) is now `ui/select.tsx`, the base-ui Select restyled to the "..." menu language: hairline popover
  hanging below the trigger (never over it), same item typography and open/close motion (so reduced motion works through the global rule), brass check on the current item, rows and triggers 44px under `touch:`, popover at least as wide
  as the trigger and 20rem tall before it scrolls. `<Select options value onValueChange>` keeps `<select>` semantics (string value, the empty string is a value, groups, disabled options, `invalid`, `name` for plain form posts);
  the book form uses it through a react-hook-form `Controller`. `ui/native-select.tsx` is deleted: one component, no second one. `isTypingTarget` moved to `lib/typing-target.ts` (also used by the header search) and now treats a Select's
  trigger and open list as typing targets, so the 1/2/3 view keys and "/" never fire while you type-ahead in a list.
- **Why**: a native list cannot be themed (colours, motion, check mark) and looked foreign next to every other menu; one shared component keeps it from drifting again.
- **Deviation**: native pickers that are not selects stay: `<input type="date">` (range picker, "Bought on") and the `<datalist>` value suggestions in the rule builder are drawn by the browser; replacing them means a date picker and a combobox, a separate unit.
- **Proof**: `ui/select.test.tsx` (role/name, check on the selected option only, picks incl. the empty value, disabled options, Arrow/Home/End/Enter/Esc/typeahead, groups, placeholder, disabled/invalid/hidden input),
  `typing-target.test.ts`, `library-form.test.ts`, the import panel test through `src/test/select.ts`; `e2e/selects.spec.ts` on desktop/tablet/mobile (Compare picker listbox, theme, keyboard, URL; Esc inside the Save dialog closes only the list and
  returns focus; edit-form PATCH; settings dirty state; no scroll jump, gutter change, width change or layout shift when opening and closing; light/dark; reduced motion; 44px on touch). Screenshots reviewed: Compare picker, edit form, Settings, light and dark, 1280 and 390.
- **Not verified**: real iOS Safari/Android pickers (emulated touch only); screen readers.

### Hydration warning: investigated, left alone
- **What**: the dev server sometimes prints "A tree hydrated but some attributes of the server rendered HTML didn't match". The only attributes involved are `aria-hidden`, `inert` and `data-base-ui-inert`.
- **Cause**: a modal (command palette, preview, sign-in) marks everything behind it inert. If it opens before React has hydrated the Suspense boundaries that stream in after the first commit, React finds attributes it did not render.
- **Reproduced** only in `next dev` with 6x CPU throttling and Ctrl+K pressed the moment `data-hydrated` is set (32 reports in 4 runs); never with a shared `?book=` link on its own. Attribute mismatches are logged in development only, and the attributes are the correct ones, so the production site is not affected.
- **Deviation**: delaying modals until the browser is idle only reduced the reports (React hydrates those boundaries at idle priority too); a reliable gate would read React's internal fibre keys. Reverted instead of shipping that.

### Edit → Cancel goes back to wherever the edit was opened
- **What**: the Edit link now records the exact page it was clicked on (`?from=` path and query: a popup over a list with its `?book=`, or the detail page). Cancel steps back in history so that page returns as it was; Save goes to the same place. Without an origin both go to the book page by a real navigation.
- **Why**: from the detail page there was no origin, so Cancel did a soft navigation to `/books/<id>`, which the intercepting route turned into the preview popup drawn over the still-mounted edit form; closing it and pressing Cancel again did nothing (same URL).
- **Proof**: `e2e/edit-return.spec.ts` (popup over a list, detail page, repeated Cancel, reload, no origin, hostile `from`) on desktop, tablet and mobile; `return-to.test.ts`.

### Library banner: informs only, same size while pinned; quieter scrollbar
- **What**: the featured banner lost its "Open" buttons and its compact pinned bar. It is the same size at the top and while pinned under the top bar, and shows one short sentence of the hovered book's description (`blurb()`: first sentence, at most 200 characters; fetched with `useBook` once the pointer has rested 150 ms, because list rows do not carry the summary). Clicking a poster is what opens a book. The scrollbar thumb is now `--rule-strong` at rest (hairline tone), `--muted-foreground` on hover and `--brass-text` while dragged, instead of solid brass.
- **Proof**: `hero.test.ts` (blurb), `e2e/library-banner.spec.ts` (pinned at the same height, no buttons, never covers the first row, blurb appears) on desktop/tablet/mobile; the scrollbar pixel test in `chrome-layout.spec.ts` reads `--scrollbar-thumb`.

### Library banner: richer details, popup kept
- **What**: the banner now shows what the list row already carries, read-only: the series (as the eyebrow, "Name · No. 2"), First edition / Signed flags and up to three categories as chips, and a ledger of Published (year), Publisher, Language, Binding, Size (in the device's cm/in), Condition, Paid and Worth now (in the owner's locale); only what is known is listed. `heroFacts()` in `hero.ts` is the pure source. At 1024px and up the ledger sits on the right and the banner is 15rem tall; below that there is no ledger and one meta line (publisher · year · binding, plus the series on phones) keeps the 13rem/10rem banner from overflowing. Clicking a poster still opens the popup; there are still no buttons in the banner and it is still the same size at the top and while pinned.
- **Why**: the banner replaces browsing the popup for the facts you glance at; the popup stays for actions (edit, status, read) and the full description.
- **Proof**: `hero.test.ts` (`heroFacts`: order, humanising, units, missing data); `e2e/library-banner.spec.ts` adds a check that the ledger (wide) or meta line (narrow) shows and that no text escapes the fixed banner box, desktop/tablet/mobile, grid and rails (a phone failure caught the blurb overflowing: fixed by one-line clamps below lg). Screenshots reviewed: dark/light desktop, tablet, phone, using the demo book with the most facts.

### List view: no permanent sideways scrollbar
- **What**: the table's columns added up to 1320px, wider than the table even on a 1920px screen (its content column is 1318px), so the sideways scrollbar was always there, and it sat under the very last row, out of sight on a long list. Now (1) columns the owner has not sized themselves shrink to fit, each in proportion to how far it is above its minimum (`fillWidths` in `list/layout.ts`; the cover is fixed, a column being dragged and any column with a stored width keep their width; nothing stored changes, resizing back to the default width forgets the stored one); (2) when the columns really are wider than the table (the owner widened them, or a narrow window) the body's own bar is hidden and a `SideScrollbar` sticks to the bottom of the window while any of the table is on screen, in sync with the rows and the heading.
- **Why**: a scrollbar should exist only when there is something to scroll, and be reachable when there is.
- **Proof**: `layout.test.ts` (`fillWidths`), `column-config.test.ts` (reset); `e2e/list-scrollbar.spec.ts` (no scrollbar and no overflow at 900/1280/1600/1920px by default; widened columns get a bar in reach at the bottom of the window, before and after scrolling down, that moves the rows and sets the heading's scrolled state); `collection-views.spec.ts` resize-by-keyboard still passes.

### List view at narrow widths; collapsible filter sidebar
- **What**: columns the owner has not sized now shrink only to 60% of their default width (or their minimum; Rating has 96px so its stars fit), so at a narrow window the table scrolls sideways with the bar in reach instead of crushing every column. The wide-screen filter sidebar can be hidden: a "Hide filters" icon in its header and a "Hide filters / Show filters" button in the toolbar (the count of active filters shows on it while hidden, and the active-filter chips stay). The choice is per browser (`codex.filters.sidebar` in localStorage, via `useFilterSidebar`); below 1024px nothing changes (drawer).
- **Why**: at 1024px the sidebar left the table 650px, which crushed the columns; hiding the sidebar gives the table the room (no scrollbar at 1024px with the demo columns).
- **Proof**: `e2e/filter-sidebar.spec.ts` (hide/show from both buttons, books widen, remembered across reload, filters still apply with the count shown, no toggle below 1024px); `e2e/list-scrollbar.spec.ts` (narrow window keeps columns at least 72px and the page does not scroll sideways).

### Favicon: Codex's own book mark
- **What**: the tab icon was the create-next-app placeholder (`src/app/favicon.ico`). Replaced with the Codex book mark from the header (`src/app/icon.svg`, oxblood cover with brass trim), a matching `favicon.ico` (16/32/48) and `apple-icon.png` (180px on cream). Next serves them through its file conventions, no metadata code. The five unused scaffold SVGs in `public/` (next, vercel, globe, file, window) are removed.
- **Proof**: `e2e/favicon.spec.ts` (head links for the icon, SVG and apple icon; each loads as an image; the SVG is the Codex mark). Browsers cache favicons hard: a hard refresh or a new tab may be needed to see it. A round "N" badge at the bottom-left of the page is the Next.js dev-mode indicator, only present under `next dev`.

### Multi-perspective code review (six reviewers) and fixes
- **What**: six reviewers (architecture/docs/deps; backend API+services+DB; backend providers/MCP/export; frontend collection+book; frontend add/reader/analytics/settings/data; frontend shared lib/shell/e2e) read the whole code base; every bug below was reproduced, fixed and covered by a test that fails without the fix.
- **Backend fixes**: Postgres-unrepresentable inputs (`price_max=1e400`, NUL bytes, huge offsets) were 500s, now 422 `invalid_value`; `POST /analytics/query` 500 at year 9999 / year 1 compare and an unauthenticated memory/CPU blow-up in gap-fill (cartesian product built before the row cap); `/health` now 503 when Postgres is unreachable; change-password shares the login throttle; MCP bad-token throttle uses the real client IP behind the proxy (one client could lock out everyone); `update_book clear_fields=["cover_url"]` works; `.codex` import validates settings and provider rows (a bad `currency` broke `GET /settings`); CSV cell over the csv field limit is a reported error, `312.0` pages is 312 not 3120; `sort=title%0A` is 422 not 500.
- **Frontend fixes**: the live-price refresh response was parsed with the wrong shape, so it always said "no price found" (the mock hid it; schema and mock now follow the backend's `{live, answered, no_data, failed}`); command palette crashed after searching in the header (shared query key with the infinite list); deleting a book flashed "not found" (its detail query was refetched into a 404); camera stayed on if the decoder chunk failed to load; keyboard Tab-in lost after a filter change; file upload/removal left lists stale; login `?next=/\evil` open redirect; chips input comma; purchase dates shifted a day in negative UTC offsets; filter codec accepted URLs the backend rejects; `groupToBookFilters` turned AND into OR; aborted uploads hung; analytics compare series misaligned with top-N; appearance prefs lost when storage is blocked; bottom nav dead quarter; 404/error pages had no h1; CSV export errors were unhandled.
- **Cleanup**: 35 unused shadcn components, ~25 dead hooks/exports/CSS/files, 11 unused npm packages, dead backend helpers removed (all grep-proven, `knip` clean); docker-compose now loads `.env`, binds the backend to localhost (it trusts `X-Forwarded-For`), README/ARCHITECTURE/README-ARCH corrected; scratch directories deleted.
- **Proof**: backend `pytest` 1087 passed, `ruff` clean; frontend `vitest` 1037+ passed (one zxing timing test flaky under load, passes alone), `tsc` and `eslint` clean; full Playwright 527 passed (5 load flakes, all pass when rerun).

### Collection header removed, ribbon lifts with the cover, README tour, backlog
- **What**: (1) the collection page no longer shows the "CODEX / The collection / 64 volumes" block: the toolbar already says "64 books", the navigation shows where you are, and it cost 140px above the first row; the page keeps an `sr-only` `<h1>` for screen readers and the document title. (2) In the library view the reading-state ribbon (right) did not lift with the cover on hover while the rarity gem (left) did: the ribbon lived outside the card's 3D plane. It is now inside `.cx-card` (`.cx-ribbon`), so both travel with the cover. (3) The "About the health score" text widget on the Library Health dashboard only pointed at another page; removed from the seeds and fixtures (and from the running demo DB); the seed test now allows no built-in free-text widget. (4) The rarity column keeps its full width when the list shrinks to fit (its badge was cut off). (5) README has a screenshot tour (`docs/screenshots/`, taken from the demo library with Playwright). (6) `docs/BACKLOG.md` collects everything the code review left open (decisions, known gaps, ideas) to revisit.
- **Proof**: `e2e/collection-3d.spec.ts` ("the reading ribbon on the right lifts together with the cover"), updated shelf gap test (measures the first shelf; the header removal brought a half-loaded second shelf into view), smoke (heading still exists), backend dashboards tests.

### Browser-only demo for GitHub Pages
- **What**: the frontend exports as a static site (`npm run build:demo`, `.github/workflows/pages.yml`) whose `/api/v1/*` is answered inside the visitor's browser: a service worker (`frontend/demo/sw.js`) relays every API request (fetch, XHR, `<img>`) to the page, which hosts the existing framework-free mock API (`fixtures/mock-api.ts`; its Node-only bits are now injected: `readSample`, `newId`, no `Buffer`). No backend, MCP server, token or real password is in the build; a throwaway demo password is shown in a banner. State is per tab: successful writes are logged in `sessionStorage` and replayed after each page load (the Edit/Read links are plain links, so a navigation restarts the mock). Static-export consequences handled: `generateStaticParams` from a pool of pre-rendered ids (`new-1..24`, `board-1..8`), base path via `withBase()` for plain hrefs / hard navigations / asset URLs, Cache Components off, the intercepting preview route left out (`page.modal.tsx` registered by server builds only), `/` reads its filters in the browser (`CollectionStatic`). Details: `docs/DEMO.md`.
- **Bug found and fixed on the way**: `useElementBox` measured once on mount, so a view that mounted while loading (no server-prefetched page: any client-side visit to `/` with an empty cache) never measured and stayed a grid of skeletons. It now uses a callback ref and measures when the element appears.
- **Proof**: `e2e-demo/demo.spec.ts` against the export served like Pages (library and covers load, every API response comes from the service worker, wrong password refused, an edit and the sign-in survive a hard navigation and reload, Start over, a second tab starts clean, a hand-added book gets a page that exists, dashboards and reader work; desktop and phone); `replay-log.test.ts`, `use-element-box.test.tsx`; the normal build, `tsc`, `eslint` and `vitest` still pass.

### Visitors see a redacted collection; session-only tokens; closed setup; single-use export links
- **What**: (1) A visitor (no session cookie, no bearer token) gets `buy_price`, `buy_date`, `bought_at`, `notes`, `lent_to`, `location` as null, `files` as `[]` and `has_file` false, in the book list, detail, by-barcode, drill-down and every MCP output (`services/viewer.py`: `Viewer`, `redact_book`). `condition`, `buy_currency`, live and market prices and the price history stay public. The side channels are closed: filters and sorts on private fields answer `403 owner_only` (`GET /books`, `/analytics/query`, `/analytics/books`), free-text `q` never searches private fields, facets carry no private values, the file routes need the owner (401), and the insight, health and goal reads leave out what is built on private data. The analytics catalogue flags each measure, dimension and field with `owner_only` (`services/analytics/privacy.py` derives the guards from the same registry, so a new private field is one flag). (2) `/tokens` needs the cookie session: a bearer token gets `403 session_required`, so a leaked agent token cannot mint more. (3) Logout and change-password bump a `session_epoch` (in `app_settings`, folded into the cookie fingerprint), so a stolen cookie dies server-side. (4) `POST /auth/setup` works only from loopback, with `BOOKLIB_ALLOW_REMOTE_SETUP=true`, or when the env bootstrap already closed it; otherwise `403 setup_forbidden` (forwarding headers count as remote, so it is safe behind a proxy). (5) The export link is bound to the token that issued it (revoking the token kills it) and works once (in-memory nonces: single process); the 10-minute TTL stays. (6) `caller_of(None)` fails closed to an anonymous caller; stdio marks its caller LOCAL explicitly. (10) The `/stats/*` routes (`legacy.py`) and `GET /books/{id}/price-history` are deleted with their docs, openapi overlay, /llms.txt text and tests (the history is in the book detail). (12) `ui.columns` (at most 40 unique identifier-like strings of at most 40 characters) and `locale` (BCP-47-like, at most 35 characters) are validated: 422. (13) Open Library text search no longer fills `published_date` from `first_publish_year` (a year is not a date).
- **Why**: the instance can be public for browsing (the collection is the point), but purchase prices, notes, shelf location, who borrowed a book and the owner's own files are private, and four holes let a visitor or a stolen credential reach them or widen their reach anyway: sorting and filtering as an oracle, tokens minting tokens, a logout that left the cookie valid, and a first-run setup anyone could race.
- **Found on the way**: a gap-filled analytics query with an empty result raised `IndexError` (`results.py`); fixed with its own test. Static MCP resources cannot take a `Context` (SDK), so they always serve the visitor view; the tools give the owner the rest.
- **Proof**: `tests/test_visitor_privacy.py` (every redacted field on every book route, owner and bearer see all, filters/sorts/`q`/facets, file routes), `tests/analytics/test_owner_only.py` (query, drill-down, catalogue flags, insights, health, goals), `tests/mcp/test_visitor.py` (tools, resources, overview), plus additions to `test_auth.py` (session epoch, setup origin, session-only tokens), `test_tokens_settings.py` (columns, locale), `mcp/test_transfer.py` (bound and single-use links), `providers/test_openlibrary.py`, `mcp/test_agent_docs.py` (removed routes gone from /llms.txt and openapi). Full backend suite: 1175 passed, 0 failed (about 7 minutes); `ruff check` and `ruff format --check` clean.

### Backlog round one, frontend: visitors, error page, HSTS, container
- **What**: (1) The UI follows the backend's visitor view: the mock API (`fixtures/mock-api.ts`, `fixtures/analytics/privacy.ts`) redacts, refuses and flags exactly like the backend (private fields null, files 401, `has_file`/price filters and sorts 403 `owner_only`, private analytics keys 403, buying goals null). A visitor is no longer offered the digital-copy filter, the price sort or the private list columns (one definition each: `forVisitor`/`sortOptionsFor` in `lib/filters/codec.ts`, `ownerOnly` on `BOOK_COLUMNS`), and a link carrying those filters still opens the list. Analytics: the catalog carries `owner_only`; widgets built on private data show "Only the owner sees this" without sending the request (`useQueryAccess`), the explorer does not offer private measures/dimensions. (2) `useRefetchWhenViewerChanges`: the server renders without the owner's cookie, so what it hands over is the visitor's copy; everything cached is refetched once the viewer is known to be the owner and again on sign-out (it replaces logout's own books invalidation). (3) `app/global-error.tsx` (its own document, OS colour scheme) and a `Strict-Transport-Security` header. (4) `frontend/Dockerfile` (multi-stage, `NEXT_STANDALONE=1` gives `output: "standalone"`, `BOOKLIB_BACKEND_URL` is a build arg) and a `frontend` service in `docker-compose.yml`. (5) The ISBN-10 side effect is documented (`PATCH {"isbn10": X}` replaces the barcode). (6) The reader's reload-on-review comment is corrected and pinned by a test.
- **Why**: the backend now hides the owner's private data from visitors; without this the UI would show empty cells, dead filters, 403 error frames and the console errors that come with them, and an owner opening a page would briefly see the visitor's server-rendered copy. A container image was the last thing between `docker compose up` and a working site.
- **Found on the way**: "bulk tagging has no UI" was stale: the bulk bar's Tag button exists; it only lacked a test.
- **Proof**: `fixtures/mock-api.test.ts`, `src/lib/filters/codec.test.ts`, `src/lib/book-columns.test.ts`, `src/lib/api/hooks.test.tsx`, `src/lib/api/schemas/analytics.test.ts`, `src/app/global-error.test.tsx`, `src/next-config.test.ts`; e2e `book.spec.ts` (visitor sees no price paid or digital copies, owner does), `collection-views.spec.ts` (bulk tagging round trip; a visitor's link with owner-only filters), `analytics.spec.ts` (visitor note instead of failure), `add-photo.spec.ts` (reload on review). The standalone server was built and run locally (HSTS served, `/api` proxied, static files); the image itself was not built (no Docker on this machine).

### The zxing decoder test no longer times out under a parallel run
- **What**: `zxing-decoder.test.ts` failed in most full `vitest` runs ("reads 9780441478125 from a PNG round trip", 5 s) but passed alone. Decoding takes 1-100 ms; the first test also paid for the dynamic import of the whole `@zxing/library` bundle, which takes seconds while 100+ test files import in parallel. The import now happens in a `beforeAll` with a 60 s allowance, so each test is held only to the time decoding takes.
- **Why**: a test that fails depending on machine load teaches people to ignore red.
- **Proof**: two consecutive full `vitest` runs, 1082 passed, 0 failed (before: this test failed in each full run of the last two work units).

### Content-Security-Policy (static, nonce-free)
- **What**: every server response now carries a `Content-Security-Policy` (`src/lib/csp.ts`, wired in `next.config.ts`): this site only (`default-src 'self'`), no plugins, no foreign `<base>` or form targets, framing by this site only, `connect-src 'self' blob: data:`, workers/frames from this site and blobs, `wasm-unsafe-eval` for OCR and pdf.js, `https:` images for the providers' covers, `unsafe-eval` only under `next dev`. Scripts keep `'unsafe-inline'` on purpose.
- **Why not a nonce or hashes**: tried before deciding. A nonce needs a per-request proxy and makes every page dynamic (the docs say PPR is incompatible), which gives up Cache Components. Hashes cannot work: the server HTML carries 15 inline scripts on `/login` alone (theme bootstrap, React's streaming runtime, the `__next_f` data pushes, different on every page); Next's experimental SRI only adds `integrity` to external files (6 of 38 script tags). What the static policy still buys: injected script files and foreign hosts are blocked, and a script cannot send data to another origin. The reader's `dangerouslySetInnerHTML` (text pages) is the one place user-supplied content becomes markup; it is the owner's own files.
- **Proof**: `src/lib/csp.test.ts` (each directive, dev vs production), `src/next-config.test.ts`, `e2e/smoke.spec.ts` (header on a page). Full desktop e2e under the dev policy (195 passed, 0 violations in the log: Chrome reports violations as console errors, which the specs assert against), then a production build (no `unsafe-eval`) against reader (txt/md/epub/pdf worker), real OCR in a worker, covers, analytics, barcode flow: 67 passed. The static GitHub Pages demo cannot send headers and has none.

### A session that ended is noticed everywhere (global 401 handling)
- **What**: `makeQueryClient` now gives the query and mutation caches an `onError` that calls `endSessionOn401` (`src/lib/api/session-expiry.ts`). When the app believes the owner is signed in and any request comes back 401, the cached sign-in state becomes a visitor's (first-run flag kept), `useRefetchWhenViewerChanges` reloads what a visitor may see, and the owner gets one toast: "You were signed out. Sign in again to keep editing."
- **Why**: before, an expired cookie left the owner controls on screen until some feature happened to handle the error; every change then failed with an unexplained error.
- **What it ignores on purpose**: `invalid_credentials` (a wrong password at the login form is not a session ending), every non-401 status, and a visitor's own 401 (file routes answer 401 to visitors all the time). The toast cannot repeat for requests that fail together, because the first one already made the state anonymous.
- **Proof**: `src/lib/api/session-expiry.test.ts` (8 behaviours; saw 5 fail before the change), e2e `book.spec.ts` (session expires, the owner steps the rating down: toast, Edit link and rating slider gone). Full vitest 1100 passed; `tsc` and ESLint clean; book, smoke and collection-views e2e on all three viewports: 136 passed.

## Backlog round two (2026-12-04)

The rest of `BACKLOG.md`, done by parallel work packages; each entry below says what, why and how it was proven.

### Data hygiene: ISBN normalisation, import atomicity, orphan images, off-loop Pillow
- **What**: (1) `services/isbn.py`: digits are matched ASCII-only (`re.ASCII`), and an `ISBN`, `ISBN-10/13`, `ISBN13:`, `ISBN:` label (any case, spaces/hyphens/NBSP around it) is stripped before the usual separator cleanup; the ISBN-10 `X` check digit still works in either case. Every caller (schemas, search, CSV, providers, MCP, lookup) goes through `normalise_barcode`/`normalise_isbn10`, so one fix covers them all. (2) `settings_io.load_documents` parses `provider_settings.json`/`settings.json`/`dashboards.json` before `import_records`; an unreadable one is 422 `invalid_archive` with nothing written (EXPORT_FORMAT.md "Validation" now says so; wrong-shaped but valid JSON is still ignored). (3) New `services/image_cleanup.py` (`referencing_columns`, `count_orphans`, `delete_orphans(session, grace)`) and cron CLI `python -m booklib.cleanup_images [--grace-minutes N] [--dry-run]`. It finds images no FK references (columns discovered from the models, pinned against the live schema by a test), skips rows younger than the grace (default 60 min) and rows locked by an in-flight save (`FOR UPDATE SKIP LOCKED`). `store_image` now refreshes `created_at` when known bytes are uploaded again, so an old orphan that is re-uploaded is not swept before it is attached. Documented in README and ARCHITECTURE (images row + "Orphan-image cleanup" bullet). (4) `store_image` runs `process_image` in `asyncio.to_thread`; `covers._color_of` does the same for the dominant-colour decode.
- **Why**: all four were verified findings of the multi-perspective review (BACKLOG "Not fixed"): non-ASCII digits were accepted by `\d`, a pasted `ISBN: ...` was rejected, a bad settings file failed only after the books were committed (contradicting EXPORT_FORMAT.md), image rows were never reclaimed, and Pillow decoding blocked the event loop.
- **Proof**: `tests/test_isbn.py` (30 cases: prefixes, X, Arabic-Indic/fullwidth digits, NBSP, ISBN-10 that starts like a prefix) and extra cases in `test_books_crud.py`; `test_transfer_settings.py` (malformed side documents leave zero books, not read unless asked, import-twice idempotent with settings); `test_images.py` (spy proves `process_image` runs off the loop thread and errors still map to 422 `unsupported_image`); `test_image_cleanup.py` (cover/spine kept, replaced cover and deleted book swept, grace, re-upload restarts grace, dry run, locked row skipped, FK drift guard, export/import round trip loses no referenced image, CLI output and exit codes). ruff check/format clean; full backend pytest green.

### Backend platform hardening (backlog: throttle, layering, casts, cache headers, live prices, provider cosmetics)

- **What**
  - Login throttle: one client-IP rule in `booklib/client_ip.py` (used by `api/auth.py` and `mcp/gate.py`): with `BOOKLIB_TRUST_PROXY` the entry `BOOKLIB_TRUSTED_PROXY_HOPS` (default 1) from the right of `X-Forwarded-For`; a short chain or a non-IP entry falls back to the peer address; the header is ignored when the flag is off. `LoginThrottle` is bounded (ordered by last failure, expired keys leave from the front, cap 10,000 keys, least recently failed evicted first). Documented in `.env.example`, README, ARCHITECTURE (and the compose comment).
  - `auth.login` closes its session before hashing and the failed-login sleep, so the delay does not hold a pooled connection.
  - Layering: the export response builder is the public `api.http.archive_response` (was the private `api.transfer._download`, imported by `mcp/downloads.py`); `services.analytics.cache.cache_of(app.state)` replaces the fake `Request` in `mcp/runtime.py`; `BookCandidate` moved from `providers/base.py` to `schemas/candidate.py` (all importers updated, no re-export).
  - Type casts: `Polarity`, `DimensionType`, `GoalStatus` aliases in `schemas/analytics.py`; catalog/health/insight/goal/plan fields typed with the Literals; the 9 `# type: ignore[arg-type]` in `services/analytics` are gone (plus one more Literal mismatch in `filters._BOUNDS`).
  - `Cache-Control` on analytics (`api/caching.py`): catalog `public, max-age=300`; insights/health/goals visitors `public, max-age=60`, owner `private, no-store`, both `Vary: Cookie, Authorization`; `POST /analytics/query|books` `no-store`.
  - Live prices: `RefreshSummary.partial` (answered but a provider failed) next to `updated`/`no_data`/`failed`; CLI summary line has `partial=` and exits 1 on failed or partial. ISBNdb takes the currency from the response (`currency` on offer or book), else the new provider setting `currency` (default USD, validated against `booklib/currencies.py`, ISO 4217).
  - Provider cosmetics: `httpx.DecodingError` / `TooManyRedirects` become clear `ProviderError`s; ISBNdb text search puts the author in the query (no `column` restriction); CSV `currency_of` only accepts symbols and listed ISO 4217 codes; `parse_rating` scales `N/M` and `N%` to 0-5 instead of gluing digits ("4.5/5" was 4.6).
- **Why**: findings of the multi-perspective review that were verified and left open (BACKLOG "Not fixed" and "Enhancement ideas"). The old throttle key was client-controlled and unbounded, a shared cache could have served the owner's analytics to a visitor, and a broken price provider was invisible to cron.
- **Proof**: new tests `tests/test_client_ip.py`, `tests/test_throttle.py` (rotating keys stay under the cap), `tests/analytics/test_cache_headers.py`, `tests/providers/test_http_errors.py`, `tests/test_csv_cells.py`, plus additions in `test_auth.py` (forged left of chain cannot dodge the throttle; failed logins with a pool of one do not starve: red before the fix, green after), `mcp/test_analytics.py` (MCP and REST share one cache), `mcp/test_transfer.py` (download headers), `providers/test_isbndb.py`, `providers/test_refresh_prices.py`. ruff check/format clean; full pytest green.

### Analytics follows the owner's currency and locale
- **What**: One `useFormatOptions()` (`features/analytics/shell`) reads the public `currency`/`locale` site settings; the pure formatters in `model/format.ts` take them explicitly (`Localization`, `BuildOptions.format`, a `format` prop on `KpiTile`, `locale` on the calendar heatmap, axis labels, shares, goal figures, filter chips and mark chips). Money shows the configured currency's symbol, no conversion (one sentence in ARCHITECTURE section 8b). Dates and month/weekday names now come from `Intl` in the owner's locale (English default now reads "Mar 9, 2026", as the calendar heatmap already did), numbers use the locale's separators, small amounts keep the currency's own minor units (JPY no longer shows `.00`), and an invalid locale string falls back to English instead of throwing. `event.widget.type as never` in the dashboard page is gone (`chartChoiceFor`).
- **Why**: Every analytics money value rendered as EUR / `en` whatever the settings said; a hard-coded `as never` hid a type hole.
- **Proof**: unit tests for the formatters (USD/en-US, EUR/de-DE, JPY/ja-JP), KPI tile, table cell, leaderboard, calendar heatmap, axis, goals, filter text, mark chip and the hook; e2e `analytics.spec.ts` "currency and locale" (the mock settings currency changes the Collection value KPI from EUR to USD; `createMockApi` takes a `settings` option); full vitest, tsc, eslint clean; analytics + analytics-hover e2e (desktop) 31 passed.

### Export/import abort on unmount, one upload implementation, shared date helpers
- **What**: `useExportRun` and the import wizard abort their request when the page is left; a cancelled, superseded or orphaned run saves no file (the manifest is read first, then one last abort check before `saveBlob`) and never writes state. `lib/upload.ts` now owns the only multipart XHR (`postForm`) and the only `UploadProgress` type (`phase` + `fraction`); `lib/api/transfer.ts` keeps just the streamed download. `BackupPanel` renders through `ExportOutcome` (new `noun` prop) instead of its own run states. `book/lib/time.ts` moved to `lib/time.ts` (book re-pointed) and gained `localDateStamp`, which replaces the UTC `toISOString().slice(0,10)` file stamps in the export fallback name and the import report. The import progress block shows no percentage when the browser cannot tell the size.
- **Why**: leaving the page mid-export used to save the file later; the same XHR plumbing and two progress types lived in two modules; a late-evening export was dated tomorrow.
- **Proof**: new tests `use-export-run.test.tsx` (unmount with a stalled fetch that ignores the signal, cancel, superseded run), `export-outcome.test.tsx` (indeterminate vs determinate), `backup-panel.test.tsx` (pinned before the refactor), import-panel unmount (dry run and real import) and progress tests, `time.test.ts localDateStamp`, `postForm` progress tests. tsc, eslint and full vitest (1178 passed) green; `e2e/data-in-settings.spec.ts` 8/8 on desktop.

### Reader PDF source, OCR abort and candidate schema hardening
- **What**: `PdfSource`: a finished stale render only removes its own in-flight entry, a failing `highlights` leaves the page unmarked instead of an unhandled rejection, and `open` destroys the loading task when the first page cannot be read. `createTesseractEngine.recognize` now races the read against the abort signal, so aborting (even while the worker loads) settles with `OcrCancelled` and leaves no listener. `bookCandidateSchema` lost `series_*`, `edition`, `live_*`, `tags` (providers never send them); `bookInputSchema` lost `live_*` and gained `metadata_source` (what `BookCreate` accepts). The compare panel lost its dead Edition/Series/Volume rows.
- **Why**: duplicate renders and unhandled rejections in the reader, a leaked closure per cancelled OCR, and frontend types that promised fields the backend neither sends nor accepts (`extra=forbid`).
- **Proof**: new `pdf-source.test.tsx`, `ocr.test.ts` (normal, abort-before-start, abort-mid-read, abort-while-loading, listener cleanup), `use-ocr.test.tsx` (uses `OcrProvider`), `schemas/candidate.test.ts`; live contract test now round-trips a candidate import against :8000 (422 for `extra.live_price`, 201 otherwise, book deleted afterwards). tsc, eslint, full vitest, add-photo and book e2e green.

### Book titles in the tab, live result count, collection casts, tsconfig churn
- **What**: `/books/[id]`, `/edit` and `/read` use `generateMetadata` (`features/book/book-metadata.ts`, pure builder in `lib/page-title.ts`): "Dune · Codex", "Edit Dune · Codex", "Reading Dune · Codex", "Book not found · Codex"; the server asks the backend without the owner cookie (visitor data); the static demo export reads titles from its fixture dataset. `ResultAnnouncer` (`features/collection/result-announcer.tsx`) is a visually hidden `role="status"` polite region in the collection ("42 books" / "1 book" / "No books match"), silent on first render and while a fetch is in flight, announced when the settled count or the filters/sort change. Removed `as never` (grouping.ts) and `as unknown as Record` (list/columns.ts, now a `Reflect.get` + `isScalar` type guard). `tsconfig.json` is now `{ "extends": "./tsconfig.base.json" }`: Next skips its automatic include/plugin rewrite for a config that extends another, so scratch `.next-*` distDirs no longer land in the include list; the base keeps only `.next/types` and `.next/dev/types` plus `**/*` globs and excludes `.next-*`.
- **Why**: tabs and history all said "Book"; screen reader users got no feedback when filters changed the result; casts hid type holes; every `next dev` with a custom distDir dirtied tsconfig.json.
- **Proof**: unit tests for the title builder, the announcer (7 cases) and plainValue over every catalogue column; e2e `toHaveTitle` for the three routes plus a missing book, and the live region in all three views (desktop and mobile); `next dev` with `NEXT_DIST_DIR=.next-e2e-f3` leaves `git diff` of tsconfig empty and prints no "reconfigured" message; `next build` (cacheComponents) passes with the new metadata and the extended tsconfig; `tsc --listFilesOnly` file set identical before and after the tsconfig split.

### Frontend module boundaries: feature public surfaces, generic shell, ESLint + graph tests
- **What**: every feature under `src/features/*` that other code uses got an `index.ts` (add, analytics, auth, book, book-form, bulk, collection, data, reader, settings); `book` and `collection` also have a deliberate `server.ts` (generateMetadata via `bookMetadata`; the server render `CollectionServer`/`CollectionSkeleton`) so no client barrel carries server code or the demo dataset. All cross-feature and route imports now go through `@/features/<name>` (60 import lines). The known violations are gone: `settings/ui.tsx` moved to `components/codex/FormBlocks.tsx` (breaks the settings <-> data cycle), `isReadableKind` moved to `lib/readable-kinds.ts` (book no longer imports reader). `components/shell` no longer imports features: the top bar takes `authMenu`/`viewSwitcher`/`compactViewSwitcher` slots filled in `app/layout.tsx`; `CommandPaletteProvider` takes a `Body` component and the feature-aggregating body (`PaletteBody`, `useBookResults`, with its test) moved to `app/command-palette-body.tsx`; `Providers` moved from `components/providers` to `app/providers.tsx` (the composition root). Enforcement: `no-restricted-imports` blocks in `eslint.config.mjs` (deep `@/features/*/*` imports forbidden outside the owning feature, with `server` and `*.css` as the only listed exceptions; `components/`, `hooks/`, `lib/` may not import features or the app), `src/eslint-boundaries.test.ts` (runs ESLint's Node API on 18 snippets) and `src/architecture.test.ts` (TypeScript-API import graph: no deep imports even via relative paths or `import()`, no upward imports, no feature/components cycle, `sideEffects` declared and no bare source imports). `package.json` gained `"sideEffects": ["**/*.css"]`.
- **Why**: "no feature imports another feature's internals" was unenforced and broken in several places; the shell depended on four features, and settings and data imported each other. A barrel alone is not free: without `sideEffects` the bundler kept every re-export, and the shell's client manifest grew from 784 KB to 1.5 MB on every route (measured from the client-reference manifests of `next build`).
- **Proof**: full vitest 172 files / 1283 tests green; `tsc --noEmit` and `eslint .` clean with no disables; the architecture test fails on a planted deep import (alias and relative) and passes without it; `next build` with its own distDir succeeds and every route's client chunk total equals the pre-change build (e.g. `/_not-found` 784 -> 784 KB, `/settings` 962 -> 961, `/` 1079 -> 1077; CSS 202 KB both); desktop e2e smoke, collection-views, book, data-in-settings, add-*, chrome-layout, default-view, analytics, edit-return, csv-export, selects green (see report).

### Generated zod schemas, drift test, mock engine parity guard, tsx mock server

- **What**
  - `scripts/export_openapi.py` writes the backend's OpenAPI document to `docs/openapi.json` without a server (deterministic: sorted keys, LF; `--check` mode); `backend/tests/test_openapi_export.py` fails when the committed copy is stale.
  - `@hey-api/openapi-ts` (zod plugin, zod 4, offline) generates `frontend/src/lib/api/generated/zod.gen.ts` (models only); ESLint ignores that one folder (the generator emits `any` for recursive `z.lazy`). npm scripts: `api:export` (needs uv), `api:codegen`, `api:generate` (both), `api:check` (Node only: regenerates into a temp folder, exits 1 on any difference).
  - The hand-kept schemas in `src/lib/api/schemas` stay (they carry defaults, Decimal coercion, `catalogForViewer`, ...), and `schemas/drift.test.ts` compares 33 response and 3 request schemas with their generated twins (keys, nullability, optionality, enum values, kinds; `schemas/schema-shape.ts` is the comparator, `schema-shape.test.ts` proves it flags added/removed/nullable/enum/kind changes). First run found real drift, fixed: `files[].has_text`, candidate `availability`/`community_ratings_count`, dashboard `created_at`/`updated_at`, query `book_filters` (was stripped, so a stored widget lost it on save), dead `revoked_at` on API tokens.
  - Mock analytics engine: not replaced. `fixtures/analytics/engine-live-contract.test.ts` (runs only with `BOOKLIB_LIVE_URL`, matches the CI `live-contract` filter) seeds 16 tagged books through the API, runs ~300 queries through both engines, compares rows/drill/totals/comparison/meta, compares the books every drill filter selects, the 422 answers and the catalog snapshot, then deletes the books. First run: 95 of 229 queries diverged. Fixed in the mock (now `engine.ts`, `grouping.ts`, `buckets.ts`, `temporal.ts`, `validation.ts`, `semantic.ts`, `filters.ts`): no gap fill for text/enum/boolean dimensions, auto-sized numeric buckets and `bucket_overrides` (they were fixed steps and ignored), the NULL "Unknown" group for temporal dimensions, one row for dimension-less queries, ordering (natural order, remaining dimensions as tiebreak, NULLs last), window applies only to the `date_field` dimension, truncation before gap fill, `live_value`/`value_delta(_pct)`/`completion_rate`/`avg_days_to_finish` semantics, 4-digit percent rounding, `book_filters`, and the validation messages (did-you-mean, filter operator/value checks, collisions, date_field, bucket overrides; request shape through the generated schema).
  - `npm run mock`, `dev:mock` and the Playwright web servers run `node --import tsx mock-server/server.ts`; `--disable-warning=MODULE_TYPELESS_PACKAGE_JSON` and the "schemas/analytics.ts must stay import-free" rule are gone.
  - `fixtures/lookup.ts` candidates now carry exactly the backend `BookCandidate` keys (no `edition`, `series_*`, `live_*`); a test pins the key set to the generated schema. Fixture files carry `has_text`.
- **Why**: the hand-kept pairs had drifted (live-price refresh bug) and nothing noticed; the 650-line mock engine duplicated the backend engine and had silently diverged in many places, so UI work and e2e ran against behaviour the real backend does not have.
- **Proof**: backend `pytest tests/test_openapi_export.py` and ruff clean; frontend `tsc`, `eslint`, full `vitest` green; parity test 337/338 on the first full run (the one failure was a Pydantic union error path, dropped as not comparable), then green; drift test demonstrated failing by adding `BookOut.isbn13` and removing `BookFileMeta.has_text` in a scratch copy of `docs/openapi.json` (reported `.isbn13: missing-in-hand-kept`, `.has_text: not-in-backend`), `api:check` exit 1 on the same edit; analytics, add-*, book, data, smoke, collection e2e specs green on desktop.
- Backend observations (not changed): `published_decade` drill filters carry the value as a string (`"1850"`) for observed rows and as an integer for gap-filled rows (Decimal serialisation vs `range`); the mock reproduces both.

### E2E: no fixed sleeps, behavioural scrollbar check, ESLint guard
- **What**: Every `page.waitForTimeout` in `frontend/e2e`, `e2e-camera`, `e2e-live` (chrome-layout, add-manual-edit, book, analytics-hover, hover-sampler, library-banner, library-covers, collection-3d, rating-stars, selects, csv-export, scanner, live rating) is replaced by a state wait. New `e2e/support/settle.ts`: `animationsIdle` (no finite CSS/Web animation running for 3 frames), `fullyOpaque` (delayed Motion fade-ins are over), `restingBox` (box unchanged for 3 frames, measured per frame in the page), `nextFrames`. Other waits are now real signals: draft present in localStorage, page label changes per turn in the reader, scroll landed and banner pinned, request responses received, `page.clock.runFor` for the scanner cooldown. `chrome-layout`'s read of `globals.css` is replaced by computed-style checks in the browser (gutter stable; Blink: scrollbar-color/width stay `auto` so `::-webkit-scrollbar` is honoured, bar 12px, square track/thumb, no arrow buttons; touch: brass `scrollbar-color`; Firefox branch read back from the live CSSOM as the `@supports not selector(::-webkit-scrollbar)` block). ESLint: `no-restricted-properties` on `waitForTimeout` for `e2e/**` and `e2e-*/**`.
- **Why**: Fixed sleeps hid races and caused the known flakes (rating-stars "hovering never moves anything" measured the hero while its delayed entrance was still easing; collection-3d sampled a pull-out animation for a fixed 500ms window). Text-matching a stylesheet pins wording, not behaviour.
- **Proof**: `npx eslint e2e e2e-camera e2e-live e2e-demo` clean; `tsc` clean; specs run with `--repeat-each=5` (see report for counts).

### Cancellable CSV export with progress
- **What**: The list's "Export CSV" now runs through `useCsvExport` (one run at a time, aborted on unmount). `mapLimit` takes an optional `AbortSignal` (starts nothing after an abort, rejects with an AbortError) and a new `raceAbort` makes the per-book wait stop at once; the concurrency limit is unchanged. `exportVisibleColumns` takes `{ signal, onProgress }`, saves nothing after a cancel (also if the cancel races the last fetch), and names the file with `localDateStamp` instead of a UTC date. The toolbar shows the `.codex` export's `ExportOutcome` under the options bar (`noun="CSV export"`, new `unit="book"` prop): determinate "123 of 800 books", Cancel, "CSV export cancelled. Nothing was saved.", and the error alert replaces the old toast. In `book-form/save.ts` the `as BookInput` cast is a typed `BookInput` now that the schema has `metadata_source`.
- **Why**: A large selection fetched every book record with no feedback and no way out, and leaving the page still saved the file later. In-flight detail requests are raced rather than killed because they share the query cache with the list's own rows.
- **Proof**: unit tests for `mapLimit`/`raceAbort` abort, the export pipeline (cancel mid-way: no further fetches, AbortError, no file; progress steps; local stamp), `ListToolbar` (progress, no double start, cancel, unmount), `ExportOutcome` unit, pinned `createBookFromForm` payloads; e2e `csv-export.spec.ts` (cancel saves no file; progress then download). Full vitest 1256 passed; eslint clean on touched areas.

### CI workflow and live-contract round trips for dashboards and live prices
- **What**: `.github/workflows/ci.yml` with four jobs: backend (uv, Python 3.12, `ruff check`, `ruff format --check`, `pytest`), frontend (Node 24, `npm ci`, `next typegen`, `tsc --noEmit`, `eslint`, `vitest run`), live-contract (starts a real backend with `scripts/ci_backend.py`, runs `vitest run live-contract` with `BOOKLIB_LIVE_URL`) and e2e (Playwright desktop against the fixture mock). New live-contract tests: `dashboards-live-contract.test.ts` (create, read, update, reorder, restore-defaults, delete, visitor 401, invalid widget 422) and `live-price-live-contract.test.ts` (refresh error codes, shape, live fields and price history agree; exact stub answers). `scripts/ci_backend.py` is `run_dev.py` with a throwaway data dir and three deterministic stub providers (answers 12.34 EUR / no data / broken) so nothing needs network or API keys. `live-support.ts` holds the fetch/login helpers the live tests share (the analytics one now uses it too). README gained a CI paragraph.
- **Why**: the hand-kept zod schemas had already drifted from the backend once (live-price refresh); only a round trip against the real API catches that, and nothing ran backend lint or tests automatically. A fresh checkout also needs `next typegen` before `tsc` (`PageProps` is generated), which only a clean clone revealed.
- **Proof**: the live files ran green against a real backend on :8301 (21 tests in 4 files, 64 books and 5 dashboards before and after: no data left behind). The stub assertion was seen red against a plain backend first (`answered` was `[]`), and a mutated copy of the dashboard test failed as expected. The job command sequences ran in a fresh clone of HEAD: ruff, `next typegen`, tsc, eslint and full vitest (1183 passed, 21 live tests skipped without a URL), live-contract with a non-default admin password, and the Playwright desktop `smoke`, `analytics` and `book` specs with `CI=1` (55 passed). The YAML was parsed and every `run` script syntax-checked with `bash -n`; GitHub itself has not run it.

### Fix the 64-book shelf e2e flake: the test walked the page before the last page of books had loaded
- **What**: `collection-3d.spec.ts` "shelf: every resting book is drawn sanely" now scrolls to the end of the page first (which is what makes the collection fetch its second page) and waits for the toolbar's "64 books · showing 60" to lose its "showing" part before it walks the shelf. No app code changed.
- **Why**: the collection page loads 60 books (`PAGE_SIZE`) and fetches the rest when the end sentinel scrolls into view. The test read `scrollHeight` right after the first paint and walked 60 books' worth of shelf; whether the last 4 books were fetched (and in which place they ended up) depended on timing, hence "looked at 60, expected 64", only under parallel load. The virtualiser is fine (rows 0..n were all mounted at every walked position). Earlier attempts (waiting for ids to settle, instant scroll, viewport coverage) could not help because the books were not in the DOM at all; a first attempt that waited for the "Load more" button to disappear also passed too early, as the button turns into "Loading…" while the page is in flight.
- **Proof**: `collection-3d.spec.ts --project=desktop --repeat-each=6`: 78 passed (before: 10 of 15 shelf walks failed at --repeat-each=3). All three projects `--repeat-each=3`: 99 passed, 18 skipped (hover-only tests). tsc and eslint (`e2e`, `src/features/collection`) clean.

### Tablet/mobile e2e flakes handled at the cause
- **What**: (1) "save to dashboard" on tablet/mobile: already fixed in the round-two e2e rework (the `select` helper matched a closing select-content as well as the open one); re-verified 3x on all three viewports. (2) rating-stars on tablet: stable since the rework (waits on resting boxes and fully faded-in stars, not sleeps); re-verified. (3) Stress runs (4-6x, all viewports) found two more rare flakes, both fixed here. WebKit reports a fetch it cancelled itself during a navigation as an uncaught `... due to access control checks` page error; the `problems` fixture now ignores exactly that message in WebKit (every request is same-origin and handled by react-query). `<html data-hydrated>` was set by the root alone, but the shell's two Suspense boundaries (top bar, bottom nav) hydrate later, so a fast click opened a modal over a header React had not attached to ("hydrated but attributes did not match" console error). The flag now means every part is live: `HydrationMark` in the root, the top bar and the bottom nav sets it when all three have mounted. The `networkidle` workaround in `analytics.spec.ts` is gone.
- **Why**: a test that fails "sometimes under load" teaches people to ignore red; the hydration one was also a real (harmless but noisy) race.
- **Proof**: `src/components/hydration-mark.test.tsx` (failed before the component existed; flag only after all parts, any order). Stress: analytics + rating-stars + selects + smoke on desktop/tablet/mobile, 4x: 694 passed, 0 failed (the two failures in that run were `selects.spec`, where I had also dropped `networkidle`, which that spec needs for chart data; restored, 124/124 at 4x). Before the fix: 4 tablet failures in a 3x run of analytics + rating-stars. Full vitest, `tsc`, ESLint clean.

## Backlog round three (2026-12-04)

### Backend backlog package: dashboards cache headers, in-app image cleanup, decade drill values, ISBNdb request shape
- **What**: (1) `/dashboards` and `/dashboards/{id}` use `cache_per_viewer` (visitor `public, max-age=60`, owner `private, no-store`, `Vary: Cookie, Authorization`); dashboard writes answer `no-store` (`DELETE` now returns `None`/204 instead of a hand-built `Response`, so the header is applied). (2) New `services/image_cleanup_task.py`, started in the lifespan next to the price refresh: `BOOKLIB_IMAGE_CLEANUP_INTERVAL_MINUTES` (default 0 = off, because it deletes data and cron already covers it) and `BOOKLIB_IMAGE_CLEANUP_GRACE_MINUTES` (default 60, min 1); each pass takes `pg_try_advisory_xact_lock` so workers never overlap; a failing pass is logged, shutdown cancels the task; loop takes an injected `sleep`. README, `.env.example`, ARCHITECTURE updated. (3) `published_decade` is now an INTEGER expression, so drill values are ints for observed and gap-filled rows alike (mock engine: dropped the `decimal` quirk). OpenAPI unchanged. (4) ISBNdb `search_text`: request shape pinned in a test; code comment states plainly that the official docs could not be fetched (403) and nothing was verified live.
- **Why**: the dashboards definitions are identical for everyone, but the owner edits them and must see an edit at once while visitors may be a minute stale; orphan images only shrank via cron; the decade quirk made clients handle two types for one column; an unverified provider call should not look verified.
- **Proof**: new `tests/analytics/test_dashboard_cache_headers.py` (incl. guard that no owner GET is public), `tests/test_image_cleanup_task.py` (scheduling without real sleeping, lock held by another connection, lock released, off by default, lifespan start/stop), decade test in `test_query_buckets.py` (failed first with `['1980', 1990, '2000']`), mock `engine.test.ts` decade test (failed first), `test_isbndb.py` shape test. Parity test `engine-live-contract.test.ts` 337 passed against a throwaway backend on :8350; `npm run api:check` ok.

### Shelf render loop and a boundary rule that sees relative and dynamic imports
- **What**: (1) `ShelfView` packs its rows from the container's width (a number), not from the `box` object, so moving the container down the page no longer re-packs the shelves or re-runs `virtualizer.measure()`; `useElementBox` reads the box once outside the `setBox` updater so a replayed updater cannot mint a new identity each time. (2) The `no-restricted-imports` pattern lists in `eslint.config.mjs` are replaced by one rule, `codex/module-boundaries` (`eslint-rules/module-boundaries.mjs`), that resolves every import source (alias, `../` climbs, re-exports, `import()`, `require()`) against the importing file before judging it. `src/architecture.test.ts` stays as the second net.
- **Why**: The "Maximum update depth exceeded" warning appeared on tablet/mobile when the last page of books loaded: the toolbar lost its "showing 60" line, the box top moved (334 -> 286), `rows` was keyed on the box object, and React replayed the updater against a stale base, allocating a new box (and so new rows, and a new `measure()`) on every pass (about 1,800 effect runs). The lint rule could not see `../../features/x/internal` or `import("@/features/x/internal")`, so only a test caught them.
- **Proof**: Reproduced first in the dev server and in the page console (error level; the e2e `problems` fixture sees it) on the 64-book library, tablet and mobile. New `shelf-view.test.tsx` (moving the shelf must not call `packShelves`; a width change packs once) failed on the old code for that reason, and `use-element-box.test.tsx` covers the box under a layout shift. New e2e in `collection-3d.spec.ts` (all three projects) asserts no console error while the last page loads; it is a probabilistic guard (the old code tripped it in about 1 run of 24), the unit test is the deterministic one. `eslint-boundaries.test.ts` gained 20 cases (relative climbs, dynamic import, require, re-export, plus allowed spellings); 13 of the forbidden ones failed on the old config. The stronger rule found no violation in the tree. tsc, eslint, full vitest (1309 passed), collection-3d (repeat 2), collection-views and smoke on desktop/tablet/mobile pass.

### A missing book answers a real HTTP 404
- **What**: `/books/[id]`, `/books/[id]/edit` and `/books/[id]/read` now answer 404 for an id the backend does not know. A narrow `src/proxy.ts` (matcher: those three routes, document requests only, so prefetches and in-app navigations never pay a backend call) asks the backend (`features/book/missing-book.ts`, only a backend 404 counts; an outage or 5xx lets the page render) and rewrites an unknown id to `/book-not-found`. That route is a page whose `notFound()` runs while `next build` prerenders it (so its response is a real 404 and shows the app's not-found UI); under `next dev` the rewrite's own status (404) is used instead, and the page renders its `not-found.tsx` as a plain page. Title stays "Book not found · Codex" (page `metadata` in production, `not-found.tsx` metadata with an absolute title in dev, `app/site-title.ts` holds the template).
- **Why**: with Cache Components the route streams from a prerendered shell that commits to 200 before any component can call `notFound()` (Next docs: loading.md "Status codes", streaming.md "The HTTP contract"; confirmed on a production build: `notFound()` in the page gave 200 + noindex). The documented way to a request-time 404 is Proxy. The static demo export builds unchanged (proxy ignored, `/book-not-found` exported as a plain page). Dev quirks found while doing it: a page that throws `notFound()` breaks hydration under `next dev` (tab title reset, console error), and a rewrite status is ignored for a prerendered page in production while it hides the page's title; hence the two small NODE_ENV branches (documented in `proxy.ts` and `app/book-not-found/page.tsx`).
- **Proof**: `missing-book.test.ts` (404 true; 200, 500, network error false), `proxy.test.ts` (rewrite + 404 for all three routes, passthrough for a known book and for a backend outage, production leaves the status to the prerendered page, malformed percent id), `e2e/book-status.spec.ts` (200 for a known book and 404 + "Book not found · Codex" + not-found heading for an unknown one, on all three routes; the Next server asks the node mock, which already answers 404 for unknown ids). Also checked by hand against `next build` + `next start` (`/books/nope` 404 with the title, `/books/b09` 200) and `book.spec.ts` "tab titles" on both the dev and the production server.

### Book-form: candidate cast removed, file cycle broken and forbidden
- **What**: `lookupApi.importCandidate` takes `CandidateToImport` (`Pick<BookCandidate,"title"|"provider"> & Partial<BookCandidate>`, exactly what the backend's `BookCandidate` requires), so `importWithRemoteCover` builds a typed four-field candidate instead of `candidate as Parameters<...>[0]`. `SectionId` and `Failure` moved to `book-form/types.ts`, ending the `form-parts.tsx` <-> `use-form-flow.ts` type cycle; `architecture.test.ts` (with `findFileCycle` in `src/test/import-graph.ts`) now fails on any import cycle between source files, type-only imports included. The tree had no other cycle.
- **Why**: parsing the candidate through `bookCandidateSchema` would have filled its defaults (`authors: []`, `confidence: 0`, ...) into the body; typing the request what the backend declares keeps the body byte-identical. The cycle was erased at runtime but nothing stopped a new one.
- **Proof**: two tests in `save.test.ts` pin the whole import request (candidate = exactly `title, provider, cover_url, barcode`; extra = `toPayload(values) + metadata_source`) and were green before and after the change (body unchanged); `architecture.test.ts` failed with the `form-parts -> use-form-flow -> form-parts` path before the move and passes after; `tsc`, `eslint .` and the full `vitest run` (176 files) are clean.

### Rating number width, add-photo fixture, audit review
- **What**: (1) The number beside the rating stars has `min-w-[3ch]` so "4.5" and "4.0" no longer shift the row. (2) `coverPng` (e2e fixture for the add-by-photo specs) draws tagline, title and author bold with a serif fallback list and `maxWidth`, the author at 88px instead of 64px regular. (3) `npm audit` reviewed: production dependencies carry only the accepted `epubjs`/`xmldom` risk; `cross-spawn`/`js-yaml` sit in the dev-only schema generator, whose suggested fix is a downgrade (0.97.0 vs. installed 0.99.0); documented in ARCHITECTURE, nothing changed. (4) ARCHITECTURE: boundary-rule paragraph now names `codex/module-boundaries` and `isPublicEntry`; the CSP paragraph mentions the narrow `src/proxy.ts`.
- **Why**: (1) the stars test failed on Linux CI because the fallback font has proportional digits; (2) on CI only "PIRANESI" was read from the cover, the thin 64px author line was lost by OCR with the Linux fallback font; (3) a finding nobody can act on should be written down once, not rediscovered.
- **Proof**: (1) new test in `e2e/rating-stars.spec.ts` (injects proportional digits; failed before the class). (2) `add-photo` and `add-manual-edit` specs 12/12 on desktop locally; the Linux font itself cannot be reproduced here, so the CI run after the push is the check. (3) `npm audit`, `npm audit --omit=dev`, `npm audit fix --dry-run`.

### Malformed book id also answers 404 (found by checking the real backend)
- **What**: `isMissingBook` counts a backend 422 as "missing" too.
- **Why**: the backend validates the id as a UUID, so `/books/nope` gets 422 (not 404) from the real API; only the mock answered 404, so the e2e passed while the real stack still said 200. No such book can exist, and the id is the request's only input.
- **Proof**: new case in `missing-book.test.ts` (failed with `expected false to be true`); by hand against the running stack: unknown UUID 404, malformed id `/books/nope` 404, `/books/nope/edit` 404, a known book 200 (production build on :3000).

### The chosen view's highlight stays visible after a switch
- **What**: each `ViewSwitcher` instance gets its own `layoutId` (`view-pill-<useId()>`) for the sliding highlight (box and brass underline).
- **Why**: the top bar renders two switchers (wide screens and compact, one hidden by CSS). Both used the layoutId `view-switcher-active`, so motion treated the hidden copy as the other end of one shared element and cross-faded the visible highlight to opacity 0; it only came back when the same view was clicked again. Seen on the demo, but it was in the normal app too.
- **Proof**: sampled the highlight's opacity per frame before the fix (1, then fading to 0 and staying there, on every switch and even on load). New e2e `collection-views.spec.ts` "the chosen view keeps its highlight ... once the switch has settled" (new `data-view-pill` marker; reads the opacity until it has been unchanged for 30 frames) failed with `Expected "1", Received "0"`, passes on desktop, tablet and mobile. After the fix, real clicks in the rebuilt demo and the production build give opacity 1 and a 2px underline for all three views; screenshot checked. tsc, eslint, 193 collection unit tests and the collection-views, default-view and library-covers specs (108 passed) are clean.

### The bulk bar is on screen as soon as selection starts
- **What**: the page entrance animation (`--animate-rise` in `globals.css`, used by `app/template.tsx`) fills `backwards` instead of `both`. The two `collection-3d` selection tests scroll the book to the middle of the window before their forced click. The demo build skips Turbopack's on-disk build cache (`next.config.ts`); `build-demo.mjs` and DEMO.md say that a demo build replaces the server build in `.next`.
- **Why**: a finished animation that still holds its `transform` makes the page wrapper the containing block of every `position: fixed` child. The bulk bar sat at the bottom of the page (y=4121 in an 800px window with 64 books) and only came into view when scrolled to the end; the book page's compact header was pinned to the page top the same way. With the bar now really floating over the bottom of a phone screen, a forced click on a book just scrolled to the edge landed on the bar. Next.js keeps a static export's build files in `.next` (`getBuildDistDir`), so a local demo build overwrote the running server build and shared its cache; one demo build shipped the old `both` from it.
- **Proof**: new e2e `collection-views.spec.ts` "the bulk bar is on screen as soon as selection starts, at the top of a long page and while scrolling" (500px-high window, checks the bar's box against the window at the top and after scrolling) failed on desktop, tablet and mobile before the CSS change and passes after. By hand with the 64-book library: bar at 726-776 of 800 at scrollY 0 and 2000 (app) and 0 and 1000 (demo, rebuilt cold), phone 651-759 of 839; screenshot checked; book page compact header at top=56 when scrolled 1200. Full e2e: 601 passed; of 5 failures, 3 (`book.spec` x2, camera scanner) passed alone, 2 were the `collection-3d` click-on-the-bar cases, fixed (36/36).

## Multi-angle review (2026-12-04)

Six parallel reviews (architecture, dead code and workarounds, backend core, backend analytics/MCP/providers, frontend features, frontend platform/analytics). Only verified findings were fixed; each fix has a test that failed before it. Proof for the whole round: backend `ruff check`, `ruff format --check`, full `pytest` (1375 passed); frontend `tsc --noEmit`, `eslint .`, full `vitest run` (185 files, 1363 passed).

### Backend
- **Backup CLI dropped provider settings**: `python -m booklib.transfer` used the global `default_registry`, which nothing ever filled, so exports carried no provider config and `--include-settings` restored none. It now builds the built-in registry; the global registry and `register()` were removed (`ProviderRegistry` stays). Test: `test_settings_round_trip_through_the_cli`.
- **Login throttle**: attempts are counted before the slow password check (`LoginThrottle.reserve`), so parallel guesses can no longer all get past `check()` (login and change-password).
- **Analytics**: bucket domains are capped like the others (`size: 0.001` from a visitor no longer builds millions of buckets); "inclusive" bucket labels only subtract 1 for whole-number steps; gap-filled booleans keep the SQL order; the result cache version includes the newest file (a file moved between books is noticed) and a slow request no longer stores its result under a newer version; a goal is not "missed" on Dec 31 while the day runs; visitors get their full two health insights; the MCP overview counts books with files, not files.
- **Import/export**: invalid dashboard rows in an archive are skipped instead of breaking `GET /dashboards`; a file named `..` can no longer make an export unreadable; CSV prices understand `1,234` / `1.234,50` and drop just the field (with a warning) for negative or over-precise values; series numbers take the first number ("1 of 3" is 1).
- **Remote fetch**: errors while reading the body become `fetch_failed` (502) instead of a raw 500; resolved addresses keep resolver order and each is tried in turn (an IPv6-first host works without an IPv6 route).
- **DNB**: a barcode lookup takes ISBN, binding and price from the scanned edition's 020 field, not the record's first one; `1.216 S.` is 1216 pages; `kart.` is a paperback.
- **Cleanup**: `services.providers.usable` replaces the duplicated active-provider filters in lookup and live prices (the test-only `enabled_providers` / `get_runtime_config` are gone); stale `type: ignore`s and an unused alias removed.

### Frontend
- **Analytics**: dashboards load when a stored widget has Decimal-string bucket sizes or a limit above 1000; clicking the folded "Other" series drills into exactly those rows, and line/radar category clicks use a category-only filter; a pending dashboard edit is saved on unmount and `pagehide` (with `keepalive`), and a failed save keeps edit mode open; touch reorder keeps the order; filtered widgets keep their "open in collection" link; collection `q` maps to analytics `q`; owners no longer flash "owner only"; validation errors on the body keep a field name.
- **Features**: the Pages / Year filter inputs keep their keystrokes (local text, debounced URL write); `/settings` is one tree at every width (rotating a phone keeps tokens, forms and running transfers); the real import hides Cancel once the server is working; Cancel/Back leave the edit page in one step after an undone edit; uploads survive collapsing the Digital copy panel and keep the guard active; barcodes accept an `ISBN-13:` label; view shortcuts stand down for alert dialogs; impossible dates are rejected; the photo review no longer leaks an object URL.
- **Cleanup**: shared `invalidateBooks` / `forgetDeletedBooks` / `ownsArrowKeys` helpers replace copies; about twenty unused or test-only exports, a duplicate debounce hook and the unused part of the `codex` barrel were removed; docs (ARCHITECTURE, README-ARCH) brought back in line with the code.

### Select all means the whole filtered result; one bulk tag/delete service for REST and MCP
- **What**: `GET /books/ids` (same params as `GET /books`, same visitor refusals, same order; `services.books.matching_ids`), `POST /books/bulk/tags` and `POST /books/bulk/delete` (owner only, one transaction each, `services/book_bulk.py`). MCP `add_tags` / `remove_tags` now call `book_bulk.edit_tags` (tool names, inputs and per-book results unchanged). The collection's "Select all" fetches every matching id when not everything is loaded ("Selecting..." meanwhile); the selection store keeps them while more pages load and drops them when the filters change. Tag and delete send the ids to the bulk routes; export gathers details for unloaded books and stashes them compactly. `invalidateBooks` also refreshes the analytics answers computed from the books (results, drill-down, insights, health, goals), and the file upload/delete paths now use it.
- **Why**: "Select all" only covered the pages loaded so far, so bulk actions and the delete count silently missed books; tagging was one PATCH per book with a `toLowerCase` rule while MCP used `casefold`; analytics stayed stale after edits.
- **Proof**: `tests/test_books_bulk.py` (ids == every page of `/books` for 11 filter sets incl. `q`, owner-only filters and sorts; visitor parity of 403s; owner-only writes; case-insensitive edits; a failing book rolls back the whole edit; unchanged books keep `updated_at`; cascade on delete), `tests/mcp` green. Frontend: `select-all.test.tsx` (pending state, full count, delete/tag send all ids), store, dialogs, `use-bulk-actions`, `hooks.test.tsx` (analytics invalidation), mock routes (`fixtures/bulk-routes.test.ts`), drift test with the regenerated OpenAPI.

### Review follow-ups: dependencies, demo mocks, MCP's REST pieces, refreshed analytics
- **What**: (1) the archive import reports refused dashboard rows as errors instead of skipping them silently. (2) `shadcn` removed from the dev dependencies: the app only used eight `data-*` variants and the accordion keyframes from its CSS, now in `globals.css`; the package itself is the scaffolding CLI. (3) The market chart on the book page is drawn with the d3 chart kit (`ChartViewport`, `ValueGrid`, `chart-text.ts`) like every other chart; `recharts` removed. (4) `pytest-cov` and its config removed: nothing ran coverage. (5) The demo / mock hosts answer export, archive import, CSV preview/import and settings transfer (`fixtures/transfer.ts`, `csv-import.ts`, `zip.ts`, multipart via `readUpload`); `mock-coverage.test.ts` fails when an OpenAPI route has no mock. (6) The export download route and its link store moved out of `mcp/` (`api/transfer.py`, `services/export_links.py`); `mcp/mount.py` only mounts `/mcp`; `tests/test_layering.py` keeps `mcp` from importing `api`. (7) A live price refresh on the book page refreshes the lists and analytics too. (8) `mypy` (pydantic plugin) runs over the backend locally and in CI.
- **Why**: (1) a restore that drops dashboards should say so. (2–4) dependencies nothing used at runtime or in CI; one chart library fewer. (5) the demo showed errors on the data settings page. (6) MCP owned REST routes and response helpers, against the layering in ARCHITECTURE §3. (7) the refreshed price was missing from totals until reload. (8) types were only checked by the editor.
- **Decisions**: MCP rate limits stay as they are (tokens are required by default and each token has its own bucket). Google Books keeps its current price: the API only reports Google Play (e-book) prices, not the physical copy's.
- **Proof**: `test_transfer_settings.py` (two refused dashboards reported), `market-chart.test.tsx`, `use-live-refresh.test.tsx` (failed before), `mock-coverage.test.ts`, `fixtures/transfer.test.ts`, `mock-export.test.ts`, `test_layering.py`; OpenAPI output byte-identical after the move. Checks at the end of the round: backend `ruff check`, `ruff format --check`, `mypy` (264 files; 301 errors fixed, 5 ignores left, each with a reason), full `pytest` (1406 passed); frontend `tsc --noEmit`, `eslint .`, `api:check`, full `vitest run` (1409 passed; the skipped ones are the live-contract suites, which need a running backend); desktop e2e 216 passed, 1 failure that passes alone (`library-covers` fast scroll).

### `<html data-hydrated>` waits for every Suspense boundary, not just the shell
- **What**: `HydrationMark` renders a hidden marker element instead of naming three fixed parts. `@/components/suspense` (React's `Suspense` plus a mark as the first child of its content and its fallback) replaces React's in all 11 boundaries; ESLint refuses `Suspense` from `react` (named import or `<React.Suspense>`) elsewhere. The flag is set when every mark in the document has run its effect. README-ARCH says so in "Adding a page".
- **Why**: the flag covered the root, the top bar and the bottom nav, but not the pages' own boundaries. A test acting on it could open a modal while the collection was still server HTML; the modal marks everything behind it inert, and React then hydrated the collection against `aria-hidden` it had not rendered (the mismatch in the e2e logs). The earlier attempt (entry "Hydration warning: investigated, left alone") found no gate short of React internals. A mark in the server HTML is that gate without internals: a part that has not hydrated is an element in the document whose effect has not run. A boundary still streaming shows its fallback, whose mark React does not hydrate while it waits, so content on its way also holds the flag back.
- **Proof**: new `e2e/hydrated-flag.spec.ts` opens the command palette synchronously when the flag flips and fails on any hydration console error. Before: `/` failed 3 of 3 with the `aria-hidden` mismatch. After: 6 routes (collection, book, analytics, settings, add, login) x desktop/tablet/mobile x 3 repeats, 54 passed. `hydration-mark.test.tsx` rewritten for the marker (a mark still in server HTML holds the flag back).

### List view: tag and category chips fill the column, then "+N"
- **What**: the tags and categories cells show as many chips as the column's width holds and "+N" for the rest, so resizing the column shows more or fewer (`views/list/chip-fit.ts`). The table passes each cell its content width (column width minus padding, already in state, so no cell measures itself); a chip's width is its text measured once per tag with an `OffscreenCanvas` in the page's font (an estimate where there is none, i.e. jsdom), plus padding, capped at the chip's `9rem`. Room for the "+N" is kept before a chip is added; the last chip shown may truncate, so a column narrower than one chip still shows a chip and the count. The phone cards have no column width and list every tag, wrapping. The tooltip still lists them all.
- **Why**: the cell always showed three chips and "+N": a narrow column cut chips mid-word and could hide the count; a wide one showed three tags with room for more.
- **Proof**: `chip-fit.test.ts` (fit, room for the count, one chip minimum, count width), `cells.test.tsx` (narrow vs wide column, all on cards, tooltip). New e2e `list-tags.spec.ts` resizes Dune's tags column 10px at a time from 640px down to the 72px minimum and back, in Chromium (desktop) and WebKit (tablet): the count is always right, no chip spills past the padding or is cut short (except the lone chip at the minimum), and the fit is within 2-3px (3 chips until 2px spare, 2 + "+1" until 2.5px). `collection-views` bulk-tag test checks the cell's tooltip, since a new tag goes last and may sit behind "+N". tsc, ESLint, full vitest (1421 passed), list/collection e2e specs.

### CI: the live-contract job no longer fails after its tests pass
- **What**: the job starts the backend with `.venv/bin/python` instead of `nohup uv run`.
- **Why**: on 51b94ec every test passed but the job failed in setup-uv's post step: the backend, still running under `uv run`, held uv's cache lock, and the post-job cache prune timed out after 300s waiting for it.
- **Proof**: the failed run's log (`Timeout (300s) when waiting for lock on .../setup-uv-cache/.lock`); the next CI run is the check.

### Dialogs have a single frame; `cn` knows the theme's shadows
- **What**: the shared dialog no longer draws its inner hairline (`before:inset-1 before:border`), so every dialog has one frame; the full-screen widget drops the card's border, background and shadow inside the dialog. `@/lib/utils` configures `cn` (`createCn` from `cn/config`) with the theme shadows `paper`, `lifted`, `float`, `stack`; the 25 files that imported the bare `cn` package use it, and ESLint refuses the bare import.
- **Why**: a design experiment the owner kept: the double frame looked busy, and the full-screen widget stacked three lines. The widget's existing `shadow-none` never applied: unconfigured, `cn` kept both `shadow-paper` and `shadow-none` and the paper shadow won.
- **Proof**: before/after screenshots of the book preview, full-screen widget, Manage dashboards and Goals (dark, desktop); a probe of the full-screen card's computed style (`box-shadow` was the paper shadow before, none after); `cn` merge checked by hand (`shadow-paper` + `shadow-none` gives `shadow-none`). tsc, ESLint, full vitest (1421 passed).
- **Follow-up**: the view switcher's sliding highlight drops its own border too (`view-switcher.tsx`); the chosen view keeps its card fill, paper shadow and brass underline inside the group's single frame.
- **Follow-up 2**: the highlight also drops its card fill and shadow: the chosen view is marked only by its brighter label and the sliding brass underline. Checked in dark and light (screenshots); the highlight e2e passes on all three viewports.

### CI: a test run that crosses midnight no longer fails the reading-status test
- **What**: `test_set_reading_status_stamps_today_by_default` reads the date just before and after the MCP call and accepts either, instead of a `TODAY` taken when the module was imported.
- **Why**: CI on 9635008 ran across midnight UTC: the module was imported on 2026-12-04, the tool stamped 2026-12-05, so two cases failed although the tool was right. No other test or module snapshots the date at import.
- **Proof**: the failed run's log (`assert '2026-12-05' == '2026-12-04'`); `tests/mcp/test_books.py` 23 passed, ruff, mypy clean.
