import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"
import { testQueryClient } from "@/test/render"
import { useBulkDelete, useBulkTagging, useExportSelection } from "./use-bulk-actions"
import { EXPORT_HANDOFF_KEY, MAX_EXPORT_IDS, readHandoff } from "./export-selection"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
const push = vi.fn()
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }))

afterEach(() => vi.restoreAllMocks())

describe("useBulkDelete", () => {
  it("forgets the deleted books' detail queries, like the single delete, instead of refetching them into a 404", async () => {
    vi.spyOn(booksApi, "bulkDelete").mockResolvedValue({ deleted: 1, missing: [] })
    const client = testQueryClient()
    client.setQueryData(qk.books.detail("b1"), { id: "b1" })
    client.setQueryData(qk.books.detail("b2"), { id: "b2" })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useBulkDelete(), { wrapper })
    await act(() => result.current.mutateAsync(["b1"]))
    expect(client.getQueryData(qk.books.detail("b1"))).toBeUndefined()
    expect(client.getQueryData(qk.books.detail("b2"))).toEqual({ id: "b2" })
  })
})

function withClient() {
  const client = testQueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  return { client, wrapper }
}

describe("bulk edits refresh the analytics", () => {
  it("a tag edit marks query results, drill-downs, insights, health and goals stale, but not the catalog or the dashboards", async () => {
    vi.spyOn(booksApi, "bulkTags").mockResolvedValue({ changed: 2, unchanged: 0, missing: [] })
    const { client, wrapper } = withClient()
    const query = { measures: ["books"], dimensions: [] } as never
    for (const key of [qk.analytics.query(query), qk.analytics.books({}, { limit: 50, offset: 0 }), qk.analytics.insights(12), qk.analytics.health, qk.analytics.goals, qk.analytics.catalog, qk.dashboards.all]) client.setQueryData(key, {})
    const { result } = renderHook(() => useBulkTagging(), { wrapper })
    await act(() => result.current.mutateAsync({ ids: ["a", "b"], add: ["x"] }))
    const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
    expect([qk.analytics.query(query), qk.analytics.books({}, { limit: 50, offset: 0 }), qk.analytics.insights(12), qk.analytics.health, qk.analytics.goals].map(stale)).toEqual([true, true, true, true, true])
    expect(stale(qk.analytics.catalog)).toBe(false)
    expect(stale(qk.dashboards.all)).toBe(false)
  })
})

describe("useExportSelection", () => {
  const book = (id: string) => ({ id, title: `T ${id}`, authors: [], cover_image_id: null, has_file: false }) as never
  const page = (ids: string[], offset: number, total: number) => ({ items: ids.map(book), total, limit: 200, offset })

  it("fetches the details of selected books the collection has not loaded, then hands them all over", async () => {
    window.sessionStorage.clear()
    const list = vi.spyOn(booksApi, "list").mockResolvedValueOnce(page(["a", "b", "c"], 0, 3))
    const { wrapper } = withClient()
    const { result } = renderHook(() => useExportSelection(), { wrapper })
    await act(() => result.current.run({ ids: ["a", "c"], loaded: [book("a")], filters: { tag: ["x"] } as never }))
    expect(list).toHaveBeenCalledTimes(1)
    expect(list.mock.calls[0][1]).toEqual({ limit: 200, offset: 0 })
    expect(readHandoff().map((item) => item.id)).toEqual(["a", "c"])
    expect(push).toHaveBeenCalledWith("/settings?tab=data&section=export&scope=selection")
  })

  it("asks for nothing when every selected book is loaded", async () => {
    window.sessionStorage.clear()
    const list = vi.spyOn(booksApi, "list")
    const { wrapper } = withClient()
    const { result } = renderHook(() => useExportSelection(), { wrapper })
    await act(() => result.current.run({ ids: ["a"], loaded: [book("a")], filters: {} as never }))
    expect(list).not.toHaveBeenCalled()
    expect(window.sessionStorage.getItem(EXPORT_HANDOFF_KEY)).toContain("T a")
  })

  it("refuses more books than an export accepts", async () => {
    window.sessionStorage.clear()
    const { wrapper } = withClient()
    const { result } = renderHook(() => useExportSelection(), { wrapper })
    const ids = Array.from({ length: MAX_EXPORT_IDS + 1 }, (_, i) => `id-${i}`)
    await act(() => result.current.run({ ids, loaded: [], filters: {} as never }))
    expect(readHandoff()).toEqual([])
  })
})
