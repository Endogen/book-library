export type BookPageKind = "detail" | "edit" | "read"

/** What the server learned about a book when it asked for its title. */
export type TitleLookup = { status: "found"; title: string } | { status: "missing" } | { status: "unknown" }

/** The tab title of a book that does not exist (also the title of the 404 page a missing book is answered with). */
export const MISSING_BOOK_TITLE = "Book not found"

const GENERIC: Record<BookPageKind, string> = { detail: "Book", edit: "Edit book", read: "Reading" }
const NAMED: Record<BookPageKind, (title: string) => string> = {
  detail: (title) => title,
  edit: (title) => `Edit ${title}`,
  read: (title) => `Reading ${title}`,
}

/** The tab title of a book page, before the site template appends " · Codex". */
export function bookPageTitle(kind: BookPageKind, lookup: TitleLookup): string {
  if (lookup.status === "missing") return MISSING_BOOK_TITLE
  const title = lookup.status === "found" ? lookup.title.trim() : ""
  return title ? NAMED[kind](title) : GENERIC[kind]
}
