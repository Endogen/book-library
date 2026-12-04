import { renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useUnsavedGuard } from "./use-unsaved-guard"

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }))

let back: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  window.history.replaceState({ page: "edit" }, "", window.location.href)
  back = vi.spyOn(window.history, "back").mockImplementation(() => undefined)
})
afterEach(() => vi.restoreAllMocks())

describe("useUnsavedGuard's history entry", () => {
  it("pushes one entry on the first change and takes it back when the form is clean again", () => {
    const push = vi.spyOn(window.history, "pushState")
    const { rerender } = renderHook(({ dirty }) => useUnsavedGuard(dirty), { initialProps: { dirty: false } })
    rerender({ dirty: true })
    expect(push).toHaveBeenCalledTimes(1)
    rerender({ dirty: false })
    // Cancel (history.back) now leaves the page in one step instead of landing on the leftover entry.
    expect(back).toHaveBeenCalledTimes(1)
  })

  it("leaves history alone when something else has been pushed on top of its entry", () => {
    const { rerender } = renderHook(({ dirty }) => useUnsavedGuard(dirty), { initialProps: { dirty: false } })
    rerender({ dirty: true })
    window.history.pushState({ page: "elsewhere" }, "", window.location.href)
    rerender({ dirty: false })
    expect(back).not.toHaveBeenCalled()
  })

  it("does not step back after release(): the save is already navigating away", () => {
    const { result, rerender } = renderHook(({ dirty }) => useUnsavedGuard(dirty), { initialProps: { dirty: true } })
    result.current.release()
    rerender({ dirty: false })
    expect(back).not.toHaveBeenCalled()
  })
})
