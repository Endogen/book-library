# The browser-only demo (GitHub Pages)

A copy of the site that anyone can open and try, with no server behind it: <https://endogen.github.io/book-library/>.
It is the real frontend, exported as static files. The API is answered inside the visitor's browser, so there is
nothing to attack and nothing to leak: the demo has no backend, no MCP server, and no access to the real library or
its password.

## What a visitor gets

- 36 books (the 12 hand-written fixture books plus generated ones, with generated covers), the three views, filters,
  search, the analytics dashboards, the reader (sample EPUB/PDF/TXT/MD), the add wizard (the fixture providers answer
  for the codes in `fixtures/lookup.ts`), settings.
- **Settings › Data and Security** work too (`fixtures/transfer.ts`): Export builds a real `.codex` file of the demo
  library in the browser (books, sample digital copies, settings; no covers, since the generated ones are SVG), Import
  reads a `.codex` or CSV (dry run preview, then the new books appear; they take ids from the pool below), the CSV
  template downloads, and Change password checks the current one (the new password lasts for that tab).
- **Browsing** needs no account, but a visitor sees no private details (prices paid, notes, loans, shelf, digital copies), exactly like on a real site. To see those and to edit, sign in as the owner with the demo password, which the banner shows
  (`DEMO_PASSWORD` in `frontend/src/demo/config.ts`; it protects nothing, change it to any word).
- Changes stay **in that tab**: they survive reloads and page navigations, a new tab starts fresh, **Start over** in the
  banner (or closing the tab) forgets them. Nothing is sent anywhere.

## How it works

| Piece | Where | What it does |
| --- | --- | --- |
| Static export | `next.config.ts` (`NEXT_PUBLIC_DEMO=1`) | `output: "export"` below a base path; no rewrites, redirects or headers; `trailingSlash: true` without the server's `skipTrailingSlashRedirect`, so the router adds the slash to every soft navigation (`/add/photo/?step=read`; without it the page payload is requested as `add/photo.txt`, which 404s and forces a full load); Cache Components off (PPR cannot be exported); the intercepting preview route is left out (`page.modal.tsx` is only registered by server builds), so a soft link to a book opens its full page; the collection's own `?book=` popup still works |
| Service worker | `frontend/demo/sw.js` | Catches `<base>/api/v1/*` (fetch, XHR and `<img>` alike) and asks the page that made the request for the answer. It also imports the installed app's share target (`public/share-target.js`), so a demo installed on Android receives shared pictures like the real app (it sets `codexPagesEndInSlash` first: the export's pages are folders) |
| In-browser API | `src/demo/mock-host.ts`, `fixtures/mock-api.ts` | The same framework-free mock the dev server and the Playwright suite use, hosted by the page |
| Gate | `src/demo/demo-gate.tsx`, `start.ts` | Holds the app back until the mock is up and the worker controls the page, so no request goes to a host without an API |
| Per-tab state | `src/demo/replay-log.ts` | Records every successful write in `sessionStorage` and replays it when a page load restarts the mock (the Edit and Read links are plain links) |
| Ids | `src/demo/dataset.ts` | A static export can only serve pages it rendered, so books and dashboards a visitor creates take ids from a pre-rendered pool (`/books/new-1`, `/analytics/board-1`, ...: 24 books, 8 dashboards, then the demo says it is full) |
| Base path | `src/lib/base-path.ts` | `withBase()` for plain `href`s, hard navigations and asset URLs (`/book-library/...`); a no-op outside the demo |

## Build, try, publish

```powershell
cd frontend
npm run build:demo        # -> frontend/.next-demo/  (DEMO_BASE_PATH=/ for a host at the domain root)
npm run serve:demo        # http://localhost:4173/book-library/  (served the way GitHub Pages does)
npm run test:demo         # Playwright against the export (desktop + phone)
```

A demo build overwrites `frontend/.next`, the server build. Next.js keeps a static export's build files in `.next` and only writes
the export to the custom folder (`getBuildDistDir` in `next/dist/build/utils.js`). So after `build:demo`, run `npm run build`
again before `next start`. The demo build also skips Turbopack's on-disk build cache (`next.config.ts`), because a demo built
from that shared cache once shipped stale CSS.

`.github/workflows/pages.yml` builds the export on every push to `main` that touches `frontend/`, runs the demo tests
against it, and deploys it. One-time setup in the repository: **Settings -> Pages -> Build and deployment -> Source:
GitHub Actions**. Then put the link in **About -> Website** (the gear next to "About" on the repository page).

## Limits, on purpose

- Reloading a page you reached through a soft link works; opening a book id that does not exist (`/books/b99`) shows
  the 404 page like any static host.
- The service worker needs a modern browser and is not available in some private windows (the demo says so).
- Digital copies are four tiny sample documents (`fixtures/files`); uploading a file adds a copy of the sample text.
- Next writes a page's payload files as `__next.books.$d$id.__PAGE__.txt` on Linux and nested
  (`__next.books/$d$id/__PAGE__.txt`) on Windows; `serve-demo.mjs` serves either so the export can be tried anywhere.
  Real Pages hosts only ever see the Linux build from the workflow.
