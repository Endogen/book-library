import type { BookFilters } from "@/lib/filters/codec"
import type { AnalyticsQuery } from "./schemas/analytics"

/** Query-key factory: the only place keys are spelled. Invalidate by prefix. */
export const qk = {
  auth: ["auth"] as const,
  books: {
    all: ["books"] as const,
    list: (filters: BookFilters) => ["books", "list", filters] as const,
    /** A flat, non-paged result (the command palette). It must not share `list`'s key: that one holds infinite-query data. */
    search: (text: string) => ["books", "search", text] as const,
    detail: (id: string) => ["books", "detail", id] as const,
  },
  facets: ["facets"] as const,
  providers: ["providers"] as const,
  settings: ["settings"] as const,
  tokens: ["tokens"] as const,
  analytics: {
    all: ["analytics"] as const,
    catalog: ["analytics", "catalog"] as const,
    /** TanStack hashes keys structurally, so equal queries share one cache entry. */
    query: (query: AnalyticsQuery) => ["analytics", "query", query] as const,
    books: (request: object, paging: { limit: number; offset: number }) => ["analytics", "books", request, paging] as const,
    insights: (limit: number) => ["analytics", "insights", limit] as const,
    health: ["analytics", "health"] as const,
    goals: ["analytics", "goals"] as const,
    /** Prefixes of everything computed from the books (query results, drill-down, insights, health, goals), not the catalog: stale after any book change. */
    fromBooks: [["analytics", "query"], ["analytics", "books"], ["analytics", "insights"], ["analytics", "health"], ["analytics", "goals"]] as const,
  },
  dashboards: {
    all: ["dashboards"] as const,
    detail: (id: string) => ["dashboards", id] as const,
  },
  /** Cross-book lists of the records (a book's own readings, loans and quotes come with `books.detail`). */
  loans: {
    all: ["loans"] as const,
    list: (open: boolean | undefined) => ["loans", "list", open ?? "all"] as const,
  },
  quotes: {
    all: ["quotes"] as const,
    list: (q: string, bookId: string | undefined) => ["quotes", "list", q, bookId ?? ""] as const,
  },
  wishlist: {
    all: ["wishlist"] as const,
    list: ["wishlist", "list"] as const,
    matches: (barcode: string, title: string, author: string) => ["wishlist", "matches", barcode, title, author] as const,
  },
  lookup: {
    barcode: (code: string, provider: string) => ["lookup", "barcode", code, provider] as const,
    text: (title: string, author: string, provider: string) => ["lookup", "text", title, author, provider] as const,
  },
}
