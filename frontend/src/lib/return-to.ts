/**
 * "Where did the user come from?" for flows that leave a page (edit a book from the preview popup, the
 * detail page, a list). One place decides what a safe return target is and how it is encoded.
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

/** The page the user is on right now (path and query), so a flow that leaves it can bring them back exactly here. */
export function currentUrl(pathname: string, search: URLSearchParams): string {
  const query = search.toString()
  return query ? `${pathname}?${query}` : pathname
}

/** Edit page link that remembers where to return to (omitted when there is no origin to return to). */
export function editHref(bookId: string, from: string | null): string {
  const base = `/books/${bookId}/edit`
  return from ? `${base}?from=${encodeURIComponent(from)}` : base
}
