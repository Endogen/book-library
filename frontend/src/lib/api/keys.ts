import type { BookFilters } from "@/lib/filters/codec"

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
  lookup: {
    barcode: (code: string, provider: string) => ["lookup", "barcode", code, provider] as const,
    text: (title: string, author: string, provider: string) => ["lookup", "text", title, author, provider] as const,
  },
}
