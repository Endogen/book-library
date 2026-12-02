/** Which other books of the collection to suggest next to a book, and why. Pure: the caller supplies candidates. */
import type { Book, BookSummary } from "@/lib/api/schemas"

export type RelatedKind = "series" | "author" | "tags"

export interface RelatedGroup {
  kind: RelatedKind
  title: string
  books: BookSummary[]
}

type Subject = Pick<Book, "id" | "authors" | "tags" | "categories" | "series_name">
export type SeriesMember = Pick<Book, "id" | "series_name" | "series_index">

const sharedCount = (a: readonly string[], b: readonly string[]) => {
  const set = new Set(a.map((v) => v.toLowerCase()))
  return b.reduce((n, v) => n + (set.has(v.toLowerCase()) ? 1 : 0), 0)
}

/** Books of the same series in reading order (unnumbered volumes last, then by title). */
export function seriesSiblings(subject: Subject, candidates: readonly (BookSummary & SeriesMember)[]): BookSummary[] {
  if (!subject.series_name) return []
  const name = subject.series_name.toLowerCase()
  return candidates
    .filter((c) => c.id !== subject.id && c.series_name?.toLowerCase() === name)
    .sort((a, b) => (a.series_index ?? Infinity) - (b.series_index ?? Infinity) || a.title.localeCompare(b.title))
}

/** Candidates ranked by number of shared tags + categories; zero overlap is dropped. */
export function bySharedTags(subject: Subject, candidates: readonly BookSummary[]): BookSummary[] {
  return candidates
    .filter((c) => c.id !== subject.id)
    .map((c) => ({ c, score: sharedCount(subject.tags, c.tags) + sharedCount(subject.categories, c.categories) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.c.title.localeCompare(b.c.title))
    .map((x) => x.c)
}

export function byAuthor(subject: Subject, candidates: readonly BookSummary[]): BookSummary[] {
  return candidates
    .filter((c) => c.id !== subject.id && sharedCount(subject.authors, c.authors) > 0)
    .sort((a, b) => a.title.localeCompare(b.title))
}

/**
 * Groups in order of relevance: series, author, tags. A book appears in the first group that claims it
 * so the page never repeats a cover.
 */
export function selectRelated(
  subject: Subject,
  pool: readonly BookSummary[],
  siblings: readonly BookSummary[] = [],
  limit = 8,
): RelatedGroup[] {
  const taken = new Set<string>([subject.id])
  const claim = (books: readonly BookSummary[]) => {
    const fresh = books.filter((b) => !taken.has(b.id)).slice(0, limit)
    fresh.forEach((b) => taken.add(b.id))
    return fresh
  }
  const author = subject.authors[0]
  const groups: RelatedGroup[] = [
    { kind: "series", title: subject.series_name ? `More in ${subject.series_name}` : "Series", books: claim(siblings) },
    { kind: "author", title: author ? `More by ${author}` : "Same author", books: claim(byAuthor(subject, pool)) },
    { kind: "tags", title: "Shelved nearby", books: claim(bySharedTags(subject, pool)) },
  ]
  return groups.filter((g) => g.books.length > 0)
}
