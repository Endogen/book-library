/**
 * "Where did the user come from?" for flows that leave the collection (edit a book from the
 * preview popup). One place decides what a safe return target is and how it is encoded.
 */

const PROBE_ORIGIN = "http://return-to.invalid"

/** A same-site relative path (`/…`), or null. Never an absolute URL, protocol-relative URL or script. */
export function safeReturnTo(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null
  try {
    return new URL(value, PROBE_ORIGIN).origin === PROBE_ORIGIN ? value : null
  } catch {
    return null
  }
}

/**
 * The collection URL behind a book popup: the same path and query without `book`, so view, filters and
 * sort survive. A popup opened through the intercepted `/books/<id>` route has no collection URL of its
 * own, so it returns to the collection root (the device remembers the last view).
 */
export function collectionReturnUrl(pathname: string, search: URLSearchParams): string {
  if (pathname.startsWith("/books/")) return "/"
  const next = new URLSearchParams(search)
  next.delete("book")
  const query = next.toString()
  return query ? `${pathname}?${query}` : pathname
}

/** Edit page link that remembers where to return to (omitted when there is no origin to return to). */
export function editHref(bookId: string, from: string | null): string {
  const base = `/books/${bookId}/edit`
  return from ? `${base}?from=${encodeURIComponent(from)}` : base
}
