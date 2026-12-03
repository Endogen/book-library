import { QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { qk } from "@/lib/api/keys"
import { emptyFilters } from "@/lib/filters/codec"
import { installFetchMock } from "@/test/fetch-mock"
import { testQueryClient } from "@/test/render"
import { useBookResults } from "./command-palette-body"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }))

const page = { items: [{ id: "b1", title: "Dune", authors: ["Frank Herbert"] }], total: 1, limit: 6, offset: 0 }

describe("useBookResults", () => {
  it("does not read the collection's infinite-query cache entry for the same search text", async () => {
    installFetchMock().on("GET", "/api/v1/books", { json: page })
    const client = testQueryClient()
    // What the collection page holds after the owner searched "dune" in the header: infinite data, same filters.
    client.setQueryData(qk.books.list({ ...emptyFilters(), q: "dune" }), { pages: [page], pageParams: [0] })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useBookResults("dune"), { wrapper })
    await waitFor(() => expect(result.current.data).toBeDefined())
    expect(result.current.data?.items.map((b) => b.title)).toEqual(["Dune"])
    // and the collection's entry still has its own shape
    expect(client.getQueryData<{ pages: unknown[] }>(qk.books.list({ ...emptyFilters(), q: "dune" }))?.pages).toHaveLength(1)
  })
})
