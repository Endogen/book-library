import { act, renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it } from "vitest"
import { useLocalSetting } from "./use-local-setting"

const MODES = ["a", "b", "c"] as const
type Mode = (typeof MODES)[number]

afterEach(() => window.localStorage.clear())

describe("useLocalSetting", () => {
  it("falls back when nothing is stored", () => {
    const { result } = renderHook(() => useLocalSetting<Mode>("t.mode", "a", MODES))
    expect(result.current[0]).toBe("a")
  })

  it("reads a stored value and ignores one that is no longer allowed", () => {
    window.localStorage.setItem("t.ok", "b")
    window.localStorage.setItem("t.stale", "zzz")
    expect(renderHook(() => useLocalSetting<Mode>("t.ok", "a", MODES)).result.current[0]).toBe("b")
    expect(renderHook(() => useLocalSetting<Mode>("t.stale", "a", MODES)).result.current[0]).toBe("a")
  })

  it("persists a change and tells other hooks on the same key", () => {
    const first = renderHook(() => useLocalSetting<Mode>("t.shared", "a", MODES))
    const second = renderHook(() => useLocalSetting<Mode>("t.shared", "a", MODES))
    act(() => first.result.current[1]("c"))
    expect(window.localStorage.getItem("t.shared")).toBe("c")
    expect(first.result.current[0]).toBe("c")
    expect(second.result.current[0]).toBe("c")
  })
})
