import { renderHook } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { useFormatOptions } from "./use-format-options"

const settings = vi.hoisted(() => ({ data: undefined as { currency: string; locale: string } | undefined }))
vi.mock("@/lib/api/hooks", () => ({ useSettings: () => ({ data: settings.data }) }))

describe("useFormatOptions", () => {
  it("reads the currency and locale from the site settings", () => {
    settings.data = { currency: "USD", locale: "en-US" }
    const { result } = renderHook(() => useFormatOptions())
    expect(result.current).toEqual({ currency: "USD", locale: "en-US" })
  })

  it("leaves the choice to the formatters while the settings load", () => {
    settings.data = undefined
    const { result } = renderHook(() => useFormatOptions())
    expect(result.current).toEqual({ currency: undefined, locale: undefined })
  })

  it("keeps the same object until the settings change", () => {
    settings.data = { currency: "EUR", locale: "de-DE" }
    const { result, rerender } = renderHook(() => useFormatOptions())
    const first = result.current
    settings.data = { currency: "EUR", locale: "de-DE" }
    rerender()
    expect(result.current).toBe(first)
    settings.data = { currency: "GBP", locale: "de-DE" }
    rerender()
    expect(result.current).not.toBe(first)
  })
})
