import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { testQueryClient } from "@/test/render"
import { useDeleteBooks } from "./hooks"
import { qk } from "./keys"
import { booksApi } from "./resources"

describe("useDeleteBooks", () => {
  it("forgets the deleted books' detail queries instead of refetching them into a 404", async () => {
    vi.spyOn(booksApi, "remove").mockResolvedValue(undefined as never)
    const client = testQueryClient()
    client.setQueryData(qk.books.detail("b1"), { id: "b1" })
    client.setQueryData(qk.books.detail("b2"), { id: "b2" })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useDeleteBooks(), { wrapper })
    await act(() => result.current.mutateAsync(["b1"]))
    expect(client.getQueryData(qk.books.detail("b1"))).toBeUndefined()
    expect(client.getQueryData(qk.books.detail("b2"))).toEqual({ id: "b2" })
  })
})
