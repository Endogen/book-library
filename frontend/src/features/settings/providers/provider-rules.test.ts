import { describe, expect, it } from "vitest"
import type { Provider } from "@/lib/api/schemas"
import { canMakeDefault, canToggleEnabled, effectiveDefaultKey, moveItem, priorityUpdates } from "./provider-rules"

const make = (key: string, over: Partial<Provider> = {}): Provider => ({
  key,
  name: key,
  enabled: true,
  is_default: false,
  priority: 10,
  configured: true,
  capabilities: ["metadata"],
  config_schema: [],
  has_secrets: {},
  config: {},
  ...over,
})

const LIST = [
  make("openlibrary", { is_default: true, priority: 10 }),
  make("googlebooks", { priority: 20 }),
  make("hardcover", { priority: 30, enabled: false, configured: false }),
]

describe("effectiveDefaultKey", () => {
  it("is the explicit default", () => {
    expect(effectiveDefaultKey(LIST)).toBe("openlibrary")
  })
  it("falls back to the first enabled, configured provider by priority", () => {
    const list = [make("late", { priority: 30 }), make("off", { priority: 5, enabled: false }), make("first", { priority: 10 })]
    expect(effectiveDefaultKey(list)).toBe("first")
  })
  it("is null when nothing can answer", () => {
    expect(effectiveDefaultKey([make("x", { enabled: false })])).toBeNull()
  })
})

describe("canToggleEnabled", () => {
  it("refuses to disable the default and says what to do", () => {
    const gate = canToggleEnabled(LIST[0], false)
    expect(gate.allowed).toBe(false)
    expect(gate.reason).toMatch(/make another provider the default first/i)
  })
  it("refuses to enable a provider that lacks required credentials", () => {
    const gate = canToggleEnabled(LIST[2], true)
    expect(gate.allowed).toBe(false)
    expect(gate.reason).toMatch(/credentials/i)
  })
  it("allows ordinary toggles", () => {
    expect(canToggleEnabled(LIST[1], false).allowed).toBe(true)
    expect(canToggleEnabled(make("k", { enabled: false }), true).allowed).toBe(true)
  })
})

describe("canMakeDefault", () => {
  it("is blocked for an unconfigured provider", () => {
    expect(canMakeDefault(LIST[2]).allowed).toBe(false)
  })
  it("is a no-op for the current default", () => {
    expect(canMakeDefault(LIST[0]).allowed).toBe(false)
  })
  it("is allowed for a configured provider, even a disabled one (it is enabled automatically)", () => {
    expect(canMakeDefault(make("k", { enabled: false })).allowed).toBe(true)
  })
})

describe("moveItem", () => {
  it("moves without mutating the input", () => {
    const moved = moveItem(["a", "b", "c"], 0, 2)
    expect(moved).toEqual(["b", "c", "a"])
  })
  it("clamps out-of-range targets", () => {
    expect(moveItem(["a", "b"], 1, 9)).toEqual(["a", "b"])
    expect(moveItem(["a", "b"], 1, -3)).toEqual(["b", "a"])
  })
})

describe("priorityUpdates", () => {
  it("renumbers in steps of ten and only reports providers whose priority changed", () => {
    const reordered = [LIST[1], LIST[0], LIST[2]]
    expect(priorityUpdates(reordered)).toEqual([
      { key: "googlebooks", priority: 10 },
      { key: "openlibrary", priority: 20 },
    ])
  })
  it("reports nothing when the order is unchanged", () => {
    expect(priorityUpdates(LIST)).toEqual([])
  })
})
