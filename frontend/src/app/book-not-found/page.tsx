import { notFound } from "next/navigation"
import { MISSING_BOOK_TITLE } from "@/features/book/server"
import NotFound from "./not-found"

// The tab title of the production build, which names the page's own metadata (see below for the dev server's).
export const metadata = { title: MISSING_BOOK_TITLE }

/**
 * The rewrite target of `src/proxy.ts` for a book that does not exist. The 404 reaches the client in two ways, because
 * the two servers render differently:
 *  - `next build` prerenders this page, and a `notFound()` while prerendering is what gives its response a 404 (the
 *    status of the proxy's rewrite is ignored for a prerendered page; the title comes from `metadata` above);
 *  - `next dev` renders per request, honours the rewrite's status and then renders `not-found.tsx` (the wording and
 *    the tab title are there), and breaks the page's hydration when `notFound()` is thrown here, so it gets the
 *    not-found page as a plain page instead.
 */
export default function Page() {
  if (process.env.NODE_ENV === "production") notFound()
  return <NotFound />
}
