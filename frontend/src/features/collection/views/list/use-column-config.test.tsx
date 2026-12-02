import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_COLUMNS } from "@/lib/book-columns"
import { STORAGE_KEY } from "./column-config"
import { useColumnConfig } from "./use-column-config"

const api = vi.hoisted(() => ({
  authenticated: false,
  serverColumns: [] as string[],
  mutate: vi.fn(),
}))

vi.mock("@/lib/api", () => ({
  useAuth: () => ({ authenticated: api.authenticated }),
  useSettings: () => ({ data: { ui: { columns: api.serverColumns, default_view: "library" }, currency: "EUR", locale: "en" } }),
  useUpdateSettings: () => ({ mutate: api.mutate }),
}))

beforeEach(() => {
  api.authenticated = false
  api.serverColumns = []
  api.mutate.mockReset()
})
afterEach(() => window.localStorage.clear())

describe("useColumnConfig, signed out", () => {
  it("starts from the shared default and remembers changes on this device only", () => {
    const { result } = renderHook(() => useColumnConfig())
    expect(result.current.config.columns).toEqual([...DEFAULT_COLUMNS])

    act(() => result.current.dispatch({ type: "toggle", key: "publisher" }))
    expect(result.current.config.columns).toContain("publisher")
    expect(JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "{}").columns).toContain("publisher")
    expect(api.mutate).not.toHaveBeenCalled()
  })

  it("prefers this device's list to the server default", () => {
    api.serverColumns = ["title", "authors"]
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: ["title", "tags"], widths: {}, density: "compact" }))
    const { result } = renderHook(() => useColumnConfig())
    expect(result.current.config.columns).toEqual(["title", "tags"])
    expect(result.current.config.density).toBe("compact")
  })
})

describe("useColumnConfig, signed in", () => {
  it("lets the account's list win over this device's", () => {
    api.authenticated = true
    api.serverColumns = ["title", "authors", "rating"]
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ columns: ["title"], widths: {}, density: "comfortable" }))
    const { result } = renderHook(() => useColumnConfig())
    expect(result.current.config.columns).toEqual(["title", "authors", "rating"])
  })

  it("saves a changed column list to the account, but not widths or density", () => {
    api.authenticated = true
    api.serverColumns = ["title", "authors"]
    const { result } = renderHook(() => useColumnConfig())

    act(() => result.current.dispatch({ type: "resize", key: "title", width: 400 }))
    act(() => result.current.dispatch({ type: "density", density: "spacious" }))
    expect(api.mutate).not.toHaveBeenCalled()
    expect(result.current.config.widths.title).toBe(400)

    act(() => result.current.dispatch({ type: "toggle", key: "tags" }))
    expect(api.mutate).toHaveBeenCalledTimes(1)
    expect(api.mutate.mock.calls[0][0]).toEqual({ ui: { columns: ["title", "authors", "tags"] } })
    // The chosen list shows at once, before the PUT settles.
    expect(result.current.config.columns).toEqual(["title", "authors", "tags"])
  })
})
