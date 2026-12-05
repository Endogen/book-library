# Codex frontend: architecture notes

Contract: `../docs/ARCHITECTURE.md` (section 5 API, 8 routes, 8b analytics UI). This file is the
map for people extending the frontend. Read `AGENTS.md` first: this is Next 16 with
`cacheComponents` (request-time data must sit inside `<Suspense>`), so much of what you know
about older Next does not apply.

## Run it

| Command | What |
|---|---|
| `npm run dev:mock` | UI on :3100 + fixture backend on :8123 (no Postgres needed). Password `codex`. |
| `npm run dev:live` | UI on :3300 proxied to a real backend on :8000 (`cd backend && uv run python ../scripts/run_dev.py`, password `codex-dev-password`). |
| `npm run mock` | Only the fixture backend (`MOCK_PORT`/`PORT`, `MOCK_PASSWORD`, `MOCK_SETUP=1`, `MOCK_LATENCY_MS`). |
| `npm run check` | typecheck + lint + vitest. |
| `npm run test:e2e` | Playwright smoke on desktop 1280 / iPad (gen 7, WebKit) / Pixel 7. Starts its own servers on :3200/:8200. |
| `BOOKLIB_LIVE_URL=http://127.0.0.1:8000 npm test -- live-contract` | Parses a real backend's responses with the app's zod schemas. |

`next.config.ts` rewrites `/api/*` and `/mcp/*` to `BOOKLIB_BACKEND_URL` (default `http://127.0.0.1:8000`),
so the browser is same-origin and cookies just work.

## Folder conventions

```
src/app/                      routes only: thin files that compose features/. layout.tsx, template.tsx, error.tsx, not-found.tsx
  @modal/(.)books/[id]/       intercepting route: soft links to /books/[id] open the preview over the current page
  books/[id]/{,read,edit}/    full pages (hard navigation / refresh)
src/features/<feature>/       everything a feature owns: components, hooks, tests. collection/, book/, auth/, add/ ...
src/components/codex/         shared design-system primitives (BookCover, PaperCard, ChartCard ...), imported per file
src/components/shell/         app chrome, generic: top bar (feature UI arrives as slots), bottom nav + FAB, global search, command palette dialog, theme toggle, nav.ts
src/components/ui/            shadcn primitives (base-ui), restyled. Keep upstream shape; do not add app logic here
src/components/providers/     QueryProvider (the TanStack client); the app-wide <Providers/> composition lives in src/app/providers.tsx
src/features/<feature>/index.ts  the feature's public surface: everything outside the feature imports from here (see ARCHITECTURE.md, "Frontend module boundaries")
src/lib/api/                  client.ts (fetch + ApiError), schemas/ (zod, one file per resource), resources.ts (fetchers), hooks.ts, analytics.ts, keys.ts (qk)
src/lib/filters/              codec.ts (BookFilters <-> URL <-> /books query) and group.ts (FilterGroup <-> BookFilters <-> URL)
src/lib/                      motion.ts, chart-tokens.ts, chart-text.ts, book-visuals.ts, format.ts, utils.ts
src/hooks/                    tiny shared hooks (useHydrated, debounce)
src/test/                     fetch mock + render helpers for vitest
fixtures/                     fixture books (+ generated covers) and the framework-free mock API (also analytics)
mock-server/                  node:http wrapper around fixtures/mock-api.ts
e2e/                          Playwright specs; e2e/support has the page.route mock + extended `test`
```

Rules of thumb: a route file never contains logic; a feature never imports from another feature's
internals (go through its exported components/hooks); anything used by two features moves to
`components/codex`, `lib` or `hooks`. Complexity is capped at 10 per function by ESLint; split instead of disabling.

## How to add a page

1. `src/app/<route>/page.tsx` stays tiny and server-side:
   ```tsx
   export const metadata = { title: "Thing" }
   export default function Page() {
     return <PageShell><PageHeader eyebrow="Library" title="Thing" /><ThingFeature /></PageShell>
   }
   ```
   Anything that reads `searchParams`, `params` or cookies must be awaited inside a `<Suspense>` child
   (see `app/page.tsx` and `app/@modal/(.)books/[id]/page.tsx`). Take `Suspense` from `@/components/suspense`, not
   from React (ESLint enforces it): it marks the boundary, so `<html data-hydrated>` waits until it is live.
2. Put the interactive part in `src/features/<feature>/` as a `"use client"` component using the hooks
   from `@/lib/api` (never call `fetch` directly).
3. Owner-only screens wrap their body in `<RequireAuth>` (`features/auth`): visitors get the sign-in prompt,
   the page never flashes. Owner-only buttons use `useAuth().authenticated`.
4. Add a nav entry once in `components/shell/nav.ts` (`NAV_ITEMS`); the top bar, bottom nav and palette all read it.
5. Add a smoke case to `e2e/smoke.spec.ts` (use `hydrated(page)` before interacting; server HTML is visible
   before React attaches), and the route to `e2e/hydrated-flag.spec.ts`.

## Data layer

- **One typed client**: `api.get/post/put/patch/delete(path, { schema, query, signal })`. Every response is
  parsed by a zod schema (the validation boundary); failures throw `ApiError { status, code, message, details }`
  with the backend's `{error:{code,message,details}}` envelope. Pydantic `Decimal` strings are coerced by `decimal`.
- **Schemas** in `lib/api/schemas/*`; use `z.infer` types, never hand-write response types. They stay hand-kept
  because they carry app logic (defaults, Decimal coercion, `catalogForViewer`); `lib/api/generated/` holds the zod
  schemas generated from the backend's OpenAPI (`npm run api:generate`) and `schemas/drift.test.ts` fails when a
  hand-kept schema and the backend model disagree (keys, nullability, enum values). The mock server runs through
  `node --import tsx`, so schema files may import each other freely.
- **Hooks** (`lib/api/hooks.ts`, `analytics.ts`): `useBooks(filters)` (infinite, 60/page), `useBook`, `useFacets`,
  `useProviders`, `useSettings`, `useTokens`, mutations (`useDeleteBooks`, `useRateBook`,
  `useImportFile`, `useImportCsv` ...; lookups and book create/update go through `booksApi` / `lookupApi` directly; export is `downloadExport` in `lib/api/transfer.ts`, not a hook), `useAuth()` and the analytics set
  (`useAnalyticsCatalog`, `useAnalyticsQuery`, `useAnalyticsBooks`, `useInsights`, `useAnalyticsHealth`, `useGoals`,
  `useDashboards`, dashboard mutations). Keys come from `qk` in `keys.ts`; invalidate by prefix.
- **Filters have ONE codec** (`lib/filters`). `parseFilters/serializeFilters/applyFilters/toApiQuery/activeChips`
  turn the URL into the `/books` query and chips. `group.ts` bridges to analytics:
  `groupToBookFilters`, `drilldownHref(group)` (null when the collection cannot express the filter, so hide the link),
  and `serializeGroup/parseGroup` for `?f=<json>`. Multi-values use repeated params (`tag=a&tag=b`), which is what
  FastAPI reads; repeated `author|tag|category` mean ALL, `rarity|condition|read_status|binding|language` mean ANY.
- **Auth**: `useAuth()` -> `{ authenticated, setupRequired, isLoading, login, setup, logout }`. `isLoading` stays true
  until hydration so server and client first render agree.

## Collection page and the view registry

`/` = server-rendered shell (`CollectionServer` prefetches the first page) + client list (`CollectionPage`).
State lives in the URL: `?view=`, filters, `?sort=`, `?q=`, `?book=<id>` (use `useCollectionFilters`, `usePreviewParam`,
`hrefWith` from `use-collection-url.ts`). The chosen view is also remembered in localStorage (`useView`).

**Plugging a real view in**: implement `CollectionViewProps` (`views/types.ts`: `books`, `onOpen`, `selection`, `loading`)
and swap the entry in `views/registry.ts`. Nothing else knows which component backs `list | shelf | library`.
`useSelection()` / `<SelectionProvider/>` is the multi-select store (shift-range, bulk bar for export/tag/delete).

**Preview**: clicking a book pushes `/?book=<id>` and opens `BookPreview` in a dialog (close = history back if we
pushed, else replace). `@modal/(.)books/[id]` shows the same preview for soft links to `/books/[id]`; a hard load
renders `app/books/[id]/page.tsx` (`BookDetail`). The preview's Open/Read/Edit are plain `<a>`: soft links to
`/books/[id]` would be intercepted right back into the modal.

## Design system

- **Tokens** in `src/app/globals.css`: colour roles as CSS variables for the light "paper" and dark "reading room"
  themes (`:root` / `.dark`), mapped to Tailwind with `@theme inline` (`bg-paper`, `text-brass-text`, `border-rule` ...).
  Brand: ink `#1b1612`, parchment `#f4ecdc`, oxblood `#6e1f2a`, forest `#1f3a2e`, brass `#b08d3c`, navy `#1c2a44`.
  Radius is capped at 2px (`--radius-*`), so `rounded-xl` still renders square-ish. Use hairlines (`border-border`), not shadows, for structure.
- **Utilities** (`@utility`): `font-display`, `eyebrow`, `small-caps`, `numeric`, `foil`, `chamfer` (+ `chamfer-tl|tr|br|bl`,
  `--chamfer` size), `ribbon-shape`, `cloth`, `paper-drop`, `ledger`, `skeleton-paper`, `safe-pb|pt|px`,
  `shadow-paper|lifted|float|stack`. The `touch:` variant targets `(pointer: coarse)`: use `touch:min-h-11` for 44px targets.
- **Fonts** (`app/fonts.ts`): Fraunces (display), Geist (UI), Geist Mono (barcodes/ISBN) via `next/font`.
- **Primitives** (`components/codex`): `BookCover`, `GeneratedCover` (typographic fallback), `Chamfer`, `PaperCard`,
  `RatingStars` (slider semantics), `RarityBadge`, `Ribbon`, `EmptyState`, `PageShell/PageHeader`,
  `ChartCard` + `ChartLegend`, and the frame for hand-built SVG charts: `ChartViewport` (measured size, the portal tooltip,
  roving keyboard focus across `[data-mark]`s) and `ChartAxes` (`ValueGrid`). There is no chart library: charts are SVG drawn
  with `d3-scale`/`d3-shape`; the analytics kit (`features/analytics/charts/kit.tsx`) adds mark interaction on top, and the
  book page's price history (`features/book/detail/sections/market-chart.tsx`) uses the frame directly.
- **Chart tokens**: `--chart-1..8` categorical (checked under deuteranopia/protanopia/tritanopia simulation, min pairwise
  CIE76 distance 19, >= 3:1 against the card), `--seq-1..7` sequential (parchment to oxblood; inverted luminance in dark),
  `--div-1..7` diverging (oxblood, parchment, navy), `--chart-grid|axis|positive|negative`. Access from code through
  `lib/chart-tokens.ts` (`categorical(i)`, `sequentialFor(v,min,max)`, `diverging(t)`), which returns `var(--token)`
  strings that work in SVG `fill`/`stroke` and flip with the theme. Never hard-code a chart colour. `ChartCard` supplies the
  frame (title, actions, legend, loading/error/empty states, "View as table" `<table>` twin for a11y); pass the data table
  as its `table` prop.
- **Motion** (`lib/motion.ts`): `ease`, `duration` (0.15/0.25/0.4 s), `spring.{snappy,smooth,book}`, `tween`,
  `variants.fade`, and `useMotionPreset(name)` which returns the reduced-motion
  twin automatically. `<MotionConfig reducedMotion="user">` is global; CSS animations are disabled by a global reduced-motion rule.
  Shared-element cover transitions use `layoutId={`cover-${id}`}` (grid -> preview). Page enter is CSS (`template.tsx`, `animate-rise`),
  deliberately without an exit animation: the App Router unmounts the old page synchronously. Use `AnimatePresence` inside a page
  (view crossfade, bulk bar).
- **a11y**: focus rings via `focus-visible:ring-*`; dialogs/sheets come from base-ui (focus trap, Escape); every icon-only
  control has an `aria-label`; touch targets >= 44px under `touch:`.

## Settings, import/export and bulk actions

- **`/settings`** (`features/settings`): tabs live in `?tab=` (`useUrlTab`, `tabs.ts`); a left rail from `md` up, stacked disclosures on phones.
  Pure rules sit beside each panel and are unit tested (`providers/provider-rules.ts` and `config-form.ts`, `library/library-form.ts`,
  `api/snippets.ts`). The credential form is generated from the provider's `config_schema`; secrets are write-only (blank on load,
  `buildUpdate` sends only what changed, `null` clears). The one-time API token lives only in `TokensSection` state and the reveal dialog;
  `useCreateToken` has `gcTime: 0` so the mutation cache cannot keep it. Appearance (theme, motion override, density) is a
  `useSyncExternalStore` store (`appearance/prefs.ts`) applied as `<html data-motion data-density>` by `AppearanceRoot`.
- **Import / export** (`features/data`, rendered as the Data tab of `/settings`; `/data?tab=export|import|backup` redirects to `/settings?tab=data&section=...`, see `next.config.ts`): `?kind=csv` selects the CSV importer. The import wizard is a reducer
  (`import/import-flow.ts`): a dry run is mandatory and any change to the file or options discards the preview, so
  `canConfirm` is only true for a fresh preview that would change something. `.codex` archives are read client-side by a small ZIP reader
  (`archive/zip-reader.ts`, `DecompressionStream`) to show the manifest and cover thumbnails in the preview, because dry runs return no images.
- **Transfers** (`lib/api/transfer.ts`): `downloadExport` (fetch + ReadableStream progress, cancellable, whole archive held as a Blob, so
  very large libraries should use the CLI); uploads go through `postForm` / `uploadFile` in `lib/upload.ts` (XHR for upload progress, then a "processing" phase). Import options are
  multipart FORM fields, not query params.
- **Bulk bar** (`features/bulk`): tag/untag, delete (typed `DELETE` above 10) and "Export selected". "Select all" selects the WHOLE
  filtered result, not only the loaded pages: when more exists than is loaded, `useSelectAllMatching` (`collection/select-all.ts`)
  asks `GET /books/ids` with the collection's filters ("Selecting…" meanwhile) and the store keeps those ids (`matching`) while more
  pages load; a filter change (`setScope`) drops them. Tag and delete send every selected id to `POST /books/bulk/tags` and
  `POST /books/bulk/delete` (one transaction per 10,000 ids; the server decides what changes). The collection's selection store
  dies with the page, so export gathers the chosen books' details (loaded ones reused, the rest paged from the same filtered list),
  stashes them compactly in `sessionStorage` (`stashHandoff`) and navigates to
  `/settings?tab=data&section=export&scope=selection`, which reads and clears it. `?ids=a,b` works too (capped at 50).
- **Cache refresh**: `invalidateBooks` (every book write: bulk, single edit, rating, files, add) refetches the books, the facets and the
  analytics answers computed from them (`qk.analytics.fromBooks`: query results, drill-down, insights, health, goals), not the catalog
  or the dashboard definitions.
- **Shared**: `lib/book-columns.ts` (list column catalogue used by the collection and by Settings > Library), `features/auth/password-field.tsx`
  and `password-rules.ts` (login/setup and Settings > Security), `components/codex/CopyButton` and `CodeSnippet`.
- **Live e2e**: `npm run e2e:live` (`playwright.live.config.ts`, specs in `e2e-live/`) starts two REAL backends (`scripts/live-backend.py`,
  own embedded Postgres each) and two Next servers; A is seeded and B is empty, so export from A and import into B is proven for real.
  The two UIs use different hostnames (`localhost` vs `127.0.0.1`) because cookies are per host, not per port.

## Wishlist

- **`/wishlist`** (`features/wishlist`, owner only: `RequireAuth`, the nav entry has `ownerOnly` and `navItemsFor(authenticated)`
  hides it from visitors in the top bar, bottom nav and palette). Books the owner wants but does not own yet; the backend keeps
  them in their own table, so nothing in the collection, its filters or analytics sees them (`docs/ARCHITECTURE.md` §3).
- **Data**: `wishlistApi` (`lib/api/resources.ts`), `lib/api/wishlist-hooks.ts` (`useWishlist` loads the whole list once;
  removal is optimistic; "bought" also runs `invalidateBooks`), zod in `schemas/wishlist.ts` (drift-tested). Sorting,
  filtering, the price verdict against the owner's "I'd pay up to", the ledger totals (per currency, never converted) and the
  form-to-API rules are pure functions in `features/wishlist/model.ts`.
- **URL**: `?priority=high|medium|low`, `?sort=added|title|price` (priority is the default), `?add=isbn|search|manual` opens
  the add dialog on that tab (the palette's "Add to wishlist" and the phone's "+" on this page link there). The text filter
  is local state.
- **Adding**: ISBN (typed with the add wizard's `IsbnInput`, or the camera via `CameraBarcode`, both exported by
  `@/features/add`) looked up like the wizard; title search through `/lookup/text`; or by hand. A candidate becomes the
  request through `lib/wish-input.ts` (`wishFromCandidate`, shared with the wizard's "Add to wishlist instead" on the barcode
  result step). Before saving, `GET /wishlist/matches` warns: the same barcode owned or wished blocks (the server would answer
  409), the same title and first author only warns (another edition).
- **Rows**: a priority ribbon on the cover (oxblood high, brass medium), best price (today's quote, else the list price), the
  verdict ("At your price", "€3.99 over your €9.00", sold out), "Bought it" (asks only price, date and shop; details, cover and
  today's quote travel with the book), and a menu (check today's price, open the offer, edit, remove with undo). An item the
  collection has meanwhile (`owned_book_id`) says so and offers to remove it.
- **Remove and undo** (`use-undoable-removal.ts`): the row is hidden at once, but the `DELETE` waits while "Undo" is offered
  and goes out when the toast times out or is dismissed, when the page is left (unmount), or when the tab closes (`pagehide`,
  sent with `keepalive`). Undo only shows the row again: re-creating the wish would lose its id, place and price check, and
  the server refuses to add a wish for a book owned meanwhile (409), the very item the row offers to remove.
- **Backup**: a whole-library `.codex` carries the wishlist; the import preview says what happens to it (`wishlistNote` in
  `data/import/import-result.ts`), and an archive whose only news is wishes can still be confirmed (`changeCount`). The
  demo's in-browser export does not carry wishes yet.
- **Mock**: `fixtures/wishlist.ts` (six wishes covering every state, routes with the backend's rules, `fixtures/wishlist.test.ts`);
  the demo hands out deterministic wish ids (`src/demo/mock-host.ts`) so its replay log stays valid.

## Cover editor (straighten, crop, rotate)

- **`features/book-form/cover-editor.tsx`** opens from "Crop or rotate" on any picked cover. Order of the edit (`Edit` in
  `image-ops.ts`): straighten (optional four corners), then rotate, then crop to a ratio; `applyEdit` renders it on a canvas.
- **Straighten corners** (`corner-picker.tsx`): four handles on the photo (drag, or focus one and use the arrow keys, Shift for
  bigger steps), outside of the cover dimmed, a 3x loupe above the finger while dragging. Crossed corners are refused
  (`isConvex`). The corners are stored as fractions of the upright photo.
- **The math** (`perspective.ts`, pure and unit-tested without a canvas): the homography from the output rectangle to the
  quad (8x8 solve), inverse mapping with bilinear sampling. The photo is scaled to at most twice the output first (a 12 MP
  phone photo never needs more), and the output is as wide as the cover's longer top/bottom edge and as tall as its longer
  side; the ratio buttons correct the proportions one photo cannot tell. Automatic corner detection is a later step.
- **Tests**: `perspective.test.ts`, `corner-picker.test.tsx`, `image-ops.test.ts`; `e2e/cover-straighten.spec.ts` paints a
  skewed red cover on a grey photo in the page, drags the four handles onto it and checks the preview is all cover, upright.

## Reading log, loans, quotes and review

- **Contract**: `docs/design/book-records.md`. A book carries `readings[]`, `loans[]` (owner only), `quotes[]`, `review` and
  `current_page`; `read_status` / `started_date` / `read_date` / `current_page` / `lent_to` mirror the log on the server.
- **Data**: zod in `schemas/records.ts` (drift-tested), `recordsApi` in `resources.ts`, hooks in `lib/api/records-hooks.ts`.
  The child routes answer only the child, so every write runs `refetchAfterRecordWrite` (the book, every list and count via
  `invalidateBooks`, the loan and quote lists). The bookmark and the review are book fields (`useSetCurrentPage`, `useSetReview`,
  optimistic like the rating).
- **Book page**: sections `reading`, `quotes` (visitors see them when there is something, without notes) and `lending` (owner
  only), planned in `features/book/lib/sections.ts` (a read in progress or a book out on loan comes right after About); the review
  sits under the rating in the hero (`detail/review.tsx`). Pure helpers (progress, date ranges, "4 months", overdue) in
  `features/book/lib/records.ts`. Empty logs are one quiet dashed line with the way to start (`QuietEmpty`).
- **Collection**: the owner-only flag filter `on_loan` (`lib/filters/codec.ts`, stripped for visitors by `forVisitor`); a brass
  hairline on library posters and a small bar in the list's status cell show how far into a book the owner is
  (`lib/reading-progress.ts`).
- **Mock**: `fixtures/records.ts` (routes and the mirroring rules, `fixtures/records.test.ts`), seeded from `fixtures/records-seed.ts`;
  books without a log get one built from their status and borrower (`withLog`). The demo hands out `reading-N` / `loan-N` / `quote-N` ids.

## Installable app and share target

- **Manifest**: `app/manifest.webmanifest`, a static file Next serves and links from every page. Name, `display: standalone`,
  start page, the paper colours and three PNG icons in `public/icons/` (192 and 512 px "any", 512 px "maskable"), drawn from
  `app/icon.svg` by `node scripts/make-app-icons.mjs`. Static on purpose: a generated `manifest.ts` is a route handler, which
  the static export only builds with `dynamic = "force-static"`, and Cache Components rejects that in the server build. Its URLs
  are relative (`./`, `icons/...`, `share-target`), so the browser resolves them against the manifest's own address and the
  GitHub Pages export below `/book-library/` installs too. That is all Chrome asks for to install; there is no offline mode.
- **Share target** (Android only: Chrome and other Chromium browsers list an *installed* web app in the system share sheet; iOS
  and desktop have no share targets). The manifest's `share_target` POSTs a shared picture (`multipart/form-data`, field `image`,
  `image/*`) to `share-target`. No page lives there: the service worker answers the POST in the browser
  (`public/share-target.js`), keeps the first picture in Cache Storage and redirects (303) to the chooser `/add/shared?shared=1`
  (`?shared=none` when the share carried no picture). This is the bridge to scanner apps such as MakeACopy: scan there, "Share"
  to Codex.
- **Chooser** (`/add/shared`, `features/add/shared/shared-choice.tsx`, owner only like every add page: a visitor signs in first
  and finds the picture waiting): shows the picture (`peekSharedImage`, which leaves it stashed) and offers two uses. *Add a book
  from this photo* opens `/add/photo?shared=1`: the photo flow takes the picture (`use-shared-photo.ts`) and starts at "read",
  replacing that address. *Use as the cover of a book I own* searches the collection (the newest books before typing) and opens
  `/books/<id>/edit?shared=1`: the edit page takes the picture (`book-form/shared-cover.ts`), drops `?shared` from the address,
  and opens the form with it as the new cover (`BookForm`'s `startCover`, a change against the saved cover) and the crop/rotate
  editor open on it (`CoverField`'s `startEditing`; the editor itself is unchanged). Nothing is saved until Save. The hand-off
  (`lib/shared-image.ts`: `peekSharedImage`, `takeSharedImage`, the names the worker uses) and `hooks/use-take-shared-image.ts`
  (take once per landing) sit below both features, because `add` already depends on `book-form`.
- **Service worker**: `public/sw.js` (imports `share-target.js`) is registered from every page by `ShareTargetWorker`
  (`features/add`, mounted in `app/providers.tsx`) with scope `/share-target`, the share URL alone: it controls no page, so it
  never stands between a page and its requests (Playwright's WebKit stops seeing a controlled page's requests in `page.route`).
  The demo registers its own worker for the whole site and imports the same `share-target.js` (`demo/sw.js`, which sets
  `codexPagesEndInSlash` so the redirect goes to the export's folder-style `add/shared/`; without the slash the exported page
  loses its query), so nothing is registered there. Without a worker (cleared site data, a browser without them) a share reaches
  the server, which has no page at `/share-target`.
- **Tests**: `lib/shared-image.test.ts` runs the worker script against Node's Request/FormData and an in-memory Cache Storage,
  peeks and takes the picture with the app's own functions, and checks the manifest sends shares to that worker in that field;
  `app/manifest.test.ts` (install fields, icon sizes read from the PNGs, relative URLs); `e2e/share-target.spec.ts` submits a real
  multipart form to the manifest's share URL (a navigation POST, which meets the worker the way a share does), then follows both
  uses (the photo flow reads the shared JPEG; the edit page saves it as Piranesi's cover after a rotation), the visitor path and a
  share without a picture. `e2e-demo/demo.spec.ts` shares a picture to the exported demo, whose own worker answers.

## Fixtures, mock server, tests

- `fixtures/books.ts`: 12 books (3 without cover to exercise the fallback) with generated SVG covers. `fixtures/mock-api.ts`:
  `createMockApi({ password, setupRequired, books })` -> `handle({ method, pathname, search, body, session })` implements books,
  facets, images, providers, lookup, settings, tokens, auth and the analytics platform (`fixtures/analytics/`: catalog,
  `POST /analytics/query` with nested AND/OR filters, multi-value fan-out, numeric buckets, time grains and `compare`; drill-down,
  insights, health, goals, five seed dashboards). Invalid queries answer 422 listing the valid keys, like the real engine.
  The mock engine is a port of the backend's, kept honest by `fixtures/analytics/engine-live-contract.test.ts`: with
  `BOOKLIB_LIVE_URL` set it seeds a throwaway tagged library, runs ~300 queries (every dashboard widget, measure, dimension, grain,
  filter operator, bucket override, comparison) through both engines and compares rows, drill filters, totals, meta and the 422s.
  It runs in the CI live-contract job (its name matches `live-contract`). The catalog is a snapshot (`snapshots/catalog.json`),
  which the same test compares with the live one.
- Unit/integration: Vitest + jsdom (`*.test.ts(x)` next to the code; `src/test/fetch-mock.ts` and `render.tsx`).
- e2e: `import { test, expect } from "./support/test"`; the `mock` fixture serves `/api/v1/*` from the fixtures with a mutable
  `mock.session.authed`, `problems` collects console errors. The Next server's own SSR fetches hit the mock server on :8200.
  WebKit note: use `pressSequentially`, not `fill`, on the header search (`type=search` never reaches React's onChange).

## Contract notes

- `FilterGroup` wire shape is `{ op: "and"|"or", children: (condition|group)[] }`, condition `{ field, op, value }`
  (`schemas/analytics.ts` mirrors `backend/src/booklib/schemas/analytics.py`; the catalog, insights, health and goals schemas
  are `looseObject`s with defaults, so new backend fields pass through).
- `/books` is strict about unknown params, so the collection never sends analytics-only filters (`started_*`).
- `GET /facets` entries are `{ value, count }`; settings are the nested `{ ui:{columns,default_view}, currency, locale }`;
  `GET /providers` carries non-secret `config` (verified against the real backend by `live-contract.test.ts`).
- The mock backend (`fixtures/mock-api.ts`) must answer with the same shapes as the real one; a schema that only the mock
  satisfies is invisible to the e2e suite. Extend `live-contract.test.ts` when you add or change an endpoint's schema.
