import { act, renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { usePreviewParam } from "./use-collection-url"

const nav = vi.hoisted(() => ({ search: "", push: vi.fn(), replace: vi.fn(), back: vi.fn() }))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, back: nav.back }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(nav.search),
}))

describe("usePreviewParam", () => {
  it("closes a preview it pushed by going back", () => {
    nav.search = ""
    const { result, rerender } = renderHook(() => usePreviewParam())
    act(() => result.current.open("b1"))
    nav.search = "book=b1"
    rerender()
    act(() => result.current.close())
    expect(nav.back).toHaveBeenCalledTimes(1)
  })

  it("forgets the push once the preview was closed with the browser's Back, so a deep-linked preview closes in place", () => {
    nav.back.mockClear()
    nav.replace.mockClear()
    nav.search = ""
    const { result, rerender } = renderHook(() => usePreviewParam())
    act(() => result.current.open("b1"))
    nav.search = "book=b1"
    rerender()
    // Browser Back: the URL loses ?book without close() being called.
    nav.search = ""
    rerender()
    // Later a preview arrives from a pasted link.
    nav.search = "book=b2"
    rerender()
    act(() => result.current.close())
    expect(nav.back).not.toHaveBeenCalled()
    expect(nav.replace).toHaveBeenCalledWith("/", { scroll: false })
  })
})
