import type { BookFilters } from "@/lib/filters/codec"
import type { AnalyticsQuery, FilterGroup } from "./schemas/analytics"

/** Query-key factory: the only place keys are spelled. Invalidate by prefix. */
export const qk = {
  auth: ["auth"] as const,
  books: {
    all: ["books"] as const,
    list: (filters: BookFilters) => ["books", "list", filters] as const,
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
    books: (filter: FilterGroup, paging: { limit: number; offset: number }) => ["analytics", "books", filter, paging] as const,
    insights: ["analytics", "insights"] as const,
    health: ["analytics", "health"] as const,
    goals: ["analytics", "goals"] as const,
  },
  dashboards: {
    all: ["dashboards"] as const,
    detail: (id: string) => ["dashboards", id] as const,
  },
  lookup: {
    barcode: (code: string, provider: string) => ["lookup", "barcode", code, provider] as const,
    text: (title: string, author: string, provider: string) => ["lookup", "text", title, author, provider] as const,
  },
}
