import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { LENGTH_UNIT_KEY, useLengthUnit } from "./use-length-unit"

afterEach(() => window.localStorage.clear())

describe("useLengthUnit", () => {
  it("starts from the locale's habit when nothing is remembered", () => {
    const { result } = renderHook(() => useLengthUnit())
    expect(result.current[0]).toBe(navigator.language === "en-US" ? "in" : "cm")
  })

  it("remembers the choice on this device and tells every user of the hook", () => {
    const first = renderHook(() => useLengthUnit())
    const second = renderHook(() => useLengthUnit())
    act(() => first.result.current[1]("in"))
    expect(window.localStorage.getItem(LENGTH_UNIT_KEY)).toBe("in")
    expect(first.result.current[0]).toBe("in")
    expect(second.result.current[0]).toBe("in")
    act(() => second.result.current[1]("cm"))
    expect(first.result.current[0]).toBe("cm")
  })

  it("still switches while storage is blocked (private mode)", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("blocked", "SecurityError")
    })
    const { result } = renderHook(() => useLengthUnit())
    const other = result.current[0] === "cm" ? "in" : "cm"
    act(() => result.current[1](other))
    expect(result.current[0]).toBe(other)
  })

  it("prefers a remembered unit and ignores junk in storage", () => {
    window.localStorage.setItem(LENGTH_UNIT_KEY, "in")
    expect(renderHook(() => useLengthUnit()).result.current[0]).toBe("in")
    window.localStorage.setItem(LENGTH_UNIT_KEY, "furlong")
    expect(["cm", "in"]).toContain(renderHook(() => useLengthUnit()).result.current[0])
  })
})
