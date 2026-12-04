import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { qk } from "@/lib/api/keys"
import { booksApi } from "@/lib/api/resources"
import { testQueryClient } from "@/test/render"
import { useLiveRefresh } from "./use-live-refresh"

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }))

afterEach(() => vi.restoreAllMocks())

describe("useLiveRefresh", () => {
  it("marks the book, the lists and the analytics built on live values stale", async () => {
    vi.spyOn(booksApi, "refreshLive").mockResolvedValue({ live: { live_price: 12 } } as never)
    const client = testQueryClient()
    const list = [...qk.books.all, "list"]
    for (const key of [qk.books.detail("b1"), list, qk.analytics.goals, qk.analytics.catalog]) client.setQueryData(key, {})
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useLiveRefresh("b1"), { wrapper })
    await act(() => result.current.mutateAsync())
    const stale = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated
    expect([stale(qk.books.detail("b1")), stale(list), stale(qk.analytics.goals)]).toEqual([true, true, true])
    expect(stale(qk.analytics.catalog)).toBe(false)
  })
})
