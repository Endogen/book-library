import { beforeEach, describe, expect, it, vi } from "vitest"
import { DEFAULT_PREFS, PREFS_KEY, applyPrefs, getPrefs, motionConfig, parsePrefs, setPrefs, subscribePrefs } from "./prefs"

beforeEach(() => {
  window.localStorage.clear()
  delete document.documentElement.dataset.motion
  delete document.documentElement.dataset.density
})

describe("parsePrefs", () => {
  it("defaults when nothing is stored", () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS)
  })
  it("survives garbage and unknown values", () => {
    expect(parsePrefs("{nope")).toEqual(DEFAULT_PREFS)
    expect(parsePrefs(JSON.stringify({ motion: "turbo", density: "compact" }))).toEqual({ motion: "system", density: "compact" })
  })
})

describe("applyPrefs", () => {
  it("writes data attributes on the root for CSS to key off", () => {
    applyPrefs({ motion: "reduce", density: "compact" })
    expect(document.documentElement.dataset.motion).toBe("reduce")
    expect(document.documentElement.dataset.density).toBe("compact")
  })
})

describe("motionConfig", () => {
  it.each([
    ["system", "user"],
    ["reduce", "always"],
    ["full", "never"],
  ] as const)("%s -> %s", (pref, expected) => expect(motionConfig(pref)).toBe(expected))
})

describe("store", () => {
  it("persists, notifies subscribers and returns a stable snapshot between changes", () => {
    const listener = vi.fn()
    const unsubscribe = subscribePrefs(listener)
    const before = getPrefs()
    expect(getPrefs()).toBe(before)
    setPrefs({ density: "compact" })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(getPrefs()).toEqual({ motion: "system", density: "compact" })
    expect(JSON.parse(window.localStorage.getItem(PREFS_KEY) ?? "{}")).toEqual({ motion: "system", density: "compact" })
    unsubscribe()
    setPrefs({ motion: "reduce" })
    expect(listener).toHaveBeenCalledTimes(1)
  })
})

describe("store without usable storage", () => {
  it("keeps the choice for the page view when the browser refuses the write (private mode, full quota)", () => {
    const refuse = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError")
    })
    try {
      setPrefs({ motion: "reduce" })
      expect(getPrefs().motion).toBe("reduce")
      expect(document.documentElement.dataset.motion).toBe("reduce")
    } finally {
      refuse.mockRestore()
    }
  })
})
