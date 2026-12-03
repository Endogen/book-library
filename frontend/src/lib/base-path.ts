/**
 * Where the app is mounted. Empty everywhere except the browser-only demo, which lives below `/<repo>` on GitHub Pages.
 * Next prefixes this for its own links and router; plain anchors, hard navigations and asset URLs go through `withBase`.
 * Inlined at build time (NEXT_PUBLIC_BASE_PATH), so it is a constant in the browser.
 */
export const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? ""

/** A same-site absolute path (`/books/1`) as it must be written in a plain `href`, `fetch` or `window.location`. */
export const withBase = (path: string): string => `${BASE_PATH}${path}`
