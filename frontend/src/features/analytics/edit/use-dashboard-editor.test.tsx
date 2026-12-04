import { QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { dashboardsApi } from "@/lib/api/analytics"
import { dashboardSchema } from "@/lib/api/schemas/analytics"
import { testQueryClient } from "@/test/render"
import { useDashboardEditor } from "./use-dashboard-editor"

const server = dashboardSchema.parse({ id: "d1", name: "Reading" })

function setup() {
  const client = testQueryClient()
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
  const hook = renderHook(() => useDashboardEditor(server), { wrapper })
  act(() => hook.result.current.enter())
  act(() => hook.result.current.edit((d) => ({ ...d, name: "Reading log" })))
  return hook
}

afterEach(() => vi.restoreAllMocks())

describe("useDashboardEditor", () => {
  it("saves a debounced edit when the editor unmounts instead of dropping it", async () => {
    const update = vi.spyOn(dashboardsApi, "update").mockResolvedValue({ ...server, name: "Reading log" })
    const { unmount } = setup()
    expect(update).not.toHaveBeenCalled()
    await act(async () => unmount())
    expect(update).toHaveBeenCalledWith("d1", expect.objectContaining({ name: "Reading log" }), { keepalive: false })
  })

  it("saves with keepalive when the page is hidden", async () => {
    const update = vi.spyOn(dashboardsApi, "update").mockResolvedValue({ ...server, name: "Reading log" })
    setup()
    await act(async () => void window.dispatchEvent(new Event("pagehide")))
    expect(update).toHaveBeenCalledWith("d1", expect.objectContaining({ name: "Reading log" }), { keepalive: true })
  })

  it("stays in edit mode with the error showing when the save on exit fails", async () => {
    vi.spyOn(dashboardsApi, "update").mockRejectedValue(new Error("offline"))
    const { result } = setup()
    let left = true
    await act(async () => void (left = await result.current.exit()))
    expect(left).toBe(false)
    expect(result.current.active).toBe(true)
    expect(result.current.status).toBe("error")
    expect(result.current.dashboard.name).toBe("Reading log")
  })

  it("leaves edit mode once the save on exit succeeds", async () => {
    vi.spyOn(dashboardsApi, "update").mockResolvedValue({ ...server, name: "Reading log" })
    const { result } = setup()
    await act(async () => void (await result.current.exit()))
    expect(result.current.active).toBe(false)
    expect(result.current.status).toBe("idle")
  })
})
