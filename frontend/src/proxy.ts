import { NextResponse, type NextRequest } from "next/server"
import { isMissingBook } from "@/features/book/server"

/** Where a document request for a book that does not exist is answered (see `app/book-not-found`). */
export const MISSING_BOOK_PATH = "/book-not-found"

/** The id in `/books/<id>[/edit|/read]`; a malformed percent sequence is kept as it is (the backend will not know it). */
function bookIdOf(pathname: string): string {
  const raw = pathname.split("/")[2] ?? ""
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

/**
 * What the 404 rewrite carries. `next build` prerenders the target page, whose own `notFound()` gives the response its
 * 404 (and a status on the rewrite would only make Next skip that page's tab title); `next dev` renders per request and
 * takes the status from the rewrite. See `app/book-not-found/page.tsx`.
 */
const missingBookInit = (): ResponseInit | undefined => (process.env.NODE_ENV === "production" ? undefined : { status: 404 })

/**
 * The HTTP status of `/books/[id]` (and its edit and reader pages) is decided here, before the page renders. The pages
 * stream from a prerendered shell, which commits to 200 first, so a `notFound()` inside them could only swap the UI,
 * never the status; Proxy runs ahead of that (docs: file-conventions/loading, "Status codes").
 *
 * Only document requests are checked: in-app navigations and prefetches carry the `rsc` header, and the app itself
 * shows its "not found" state for them.
 */
export async function proxy(request: NextRequest) {
  if (!(await isMissingBook(bookIdOf(request.nextUrl.pathname)))) return NextResponse.next()
  return NextResponse.rewrite(new URL(MISSING_BOOK_PATH, request.url), missingBookInit())
}

export const config = {
  matcher: [
    { source: "/books/:id", missing: [{ type: "header", key: "rsc" }] },
    { source: "/books/:id/(edit|read)", missing: [{ type: "header", key: "rsc" }] },
  ],
}
