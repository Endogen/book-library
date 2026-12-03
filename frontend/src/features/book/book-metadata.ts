import type { Metadata } from "next"
import { DEMO } from "@/demo/config"
import { demoBooks } from "@/demo/dataset"
import { isApiError } from "@/lib/api/errors"
import { booksApi } from "@/lib/api/resources"
import { bookPageTitle, type BookPageKind, type TitleLookup } from "./lib/page-title"

/** The static export has no server to ask: it names the books it was built with (a visitor's own books get the generic title). */
function demoTitle(id: string): TitleLookup {
  const book = demoBooks().find((b) => b.id === id)
  return book ? { status: "found", title: book.title } : { status: "unknown" }
}

/**
 * Asked without the owner's cookie, so it sees the visitor's book: the title is public, and a book the visitor
 * cannot read is "missing" just as it is on the page itself.
 */
async function lookupTitle(id: string): Promise<TitleLookup> {
  if (DEMO) return demoTitle(id)
  try {
    return { status: "found", title: (await booksApi.get(id)).title }
  } catch (error) {
    return isApiError(error) && error.status === 404 ? { status: "missing" } : { status: "unknown" }
  }
}

/** `generateMetadata` for the pages under `/books/[id]`: the tab (and history entry) names the book. */
export async function bookMetadata(kind: BookPageKind, params: Promise<{ id: string }>): Promise<Metadata> {
  const { id } = await params
  return { title: bookPageTitle(kind, await lookupTitle(id)) }
}
