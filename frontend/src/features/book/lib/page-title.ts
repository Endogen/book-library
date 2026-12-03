export type BookPageKind = "detail" | "edit" | "read"

/** What the server learned about a book when it asked for its title. */
export type TitleLookup = { status: "found"; title: string } | { status: "missing" } | { status: "unknown" }

const GENERIC: Record<BookPageKind, string> = { detail: "Book", edit: "Edit book", read: "Reading" }
const NAMED: Record<BookPageKind, (title: string) => string> = {
  detail: (title) => title,
  edit: (title) => `Edit ${title}`,
  read: (title) => `Reading ${title}`,
}

/** The tab title of a book page, before the site template appends " · Codex". */
export function bookPageTitle(kind: BookPageKind, lookup: TitleLookup): string {
  if (lookup.status === "missing") return "Book not found"
  const title = lookup.status === "found" ? lookup.title.trim() : ""
  return title ? NAMED[kind](title) : GENERIC[kind]
}
