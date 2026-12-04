import { QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { describe, expect, it, vi } from "vitest"
import { testQueryClient } from "@/test/render"
import { analyticsApi, useQueryAccess } from "./analytics"
import { qk } from "./keys"
import { authApi } from "./resources"
import { analyticsCatalogSchema } from "./schemas/analytics"

const catalog = analyticsCatalogSchema.parse({
  measures: [{ key: "books", label: "Books" }, { key: "spent", label: "Spent", owner_only: true }],
  dimensions: [],
})

describe("useQueryAccess", () => {
  function setup() {
    let signIn: (authenticated: boolean) => void = () => undefined
    vi.spyOn(authApi, "me").mockReturnValue(new Promise((resolve) => (signIn = (authenticated) => resolve({ authenticated, setup_required: false }))))
    vi.spyOn(analyticsApi, "catalog").mockResolvedValue(catalog)
    const client = testQueryClient()
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result } = renderHook(() => useQueryAccess({ measures: ["spent"] }), { wrapper })
    return { client, result, signIn: (authenticated: boolean) => signIn(authenticated) }
  }

  it("keeps checking while the session is unknown, so the owner never sees 'owner only'", async () => {
    const { client, result, signIn } = setup()
    await waitFor(() => expect(client.getQueryData(qk.analytics.catalog)).toBeDefined())
    expect(result.current).toEqual({ checking: true, blockedBy: [] })
    signIn(true)
    await waitFor(() => expect(result.current).toEqual({ checking: false, blockedBy: [] }))
  })

  it("blocks a visitor once the session says so", async () => {
    const { result, signIn } = setup()
    signIn(false)
    await waitFor(() => expect(result.current).toEqual({ checking: false, blockedBy: ["spent"] }))
  })
})
