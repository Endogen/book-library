import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { testQueryClient } from "@/test/render"
import { useDeleteBooks, useRefetchWhenViewerChanges } from "./hooks"
import { qk } from "./keys"
import { authApi, booksApi } from "./resources"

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

describe("useRefetchWhenViewerChanges", () => {
  function setup(authenticated: boolean) {
    vi.spyOn(authApi, "me").mockResolvedValue({ authenticated, setup_required: false })
    const client = testQueryClient()
    // What the server rendered (it has no cookie, so it saw a visitor's copy) and what other screens hold.
    client.setQueryData(qk.books.detail("b1"), { id: "b1", buy_price: null })
    client.setQueryData(qk.analytics.goals, [])
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    renderHook(() => useRefetchWhenViewerChanges(), { wrapper })
    return client
  }
  const stale = (client: ReturnType<typeof testQueryClient>, key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated

  it("leaves a visitor's data alone: it is what the server already rendered", async () => {
    const client = setup(false)
    await waitFor(() => expect(client.getQueryData(qk.auth)).toBeDefined())
    expect(stale(client, qk.books.detail("b1"))).toBe(false)
  })

  it("refreshes the books and the analytics once the viewer turns out to be the owner, but not the sign-in state itself", async () => {
    const client = setup(true)
    await waitFor(() => expect(stale(client, qk.books.detail("b1"))).toBe(true))
    expect(stale(client, qk.analytics.goals)).toBe(true)
    expect(stale(client, qk.auth)).toBe(false)
  })

  it("refreshes again when the owner signs out", async () => {
    const client = setup(true)
    await waitFor(() => expect(stale(client, qk.books.detail("b1"))).toBe(true))
    client.setQueryData(qk.books.detail("b1"), { id: "b1", buy_price: 3 })
    expect(stale(client, qk.books.detail("b1"))).toBe(false)
    act(() => void client.setQueryData(qk.auth, { authenticated: false, setup_required: false }))
    await waitFor(() => expect(stale(client, qk.books.detail("b1"))).toBe(true))
  })
})
