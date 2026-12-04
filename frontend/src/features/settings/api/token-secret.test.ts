import { describe, expect, it } from "vitest"
import { describeLastUsed, validateTokenName } from "./token-secret"

describe("validateTokenName", () => {
  it("accepts a normal label and trims it", () => {
    expect(validateTokenName("  Claude Code on laptop ")).toEqual({ ok: true, name: "Claude Code on laptop" })
  })
  it("rejects blank names", () => {
    expect(validateTokenName("   ")).toEqual({ ok: false, error: "Give the token a name so you can recognise it later." })
  })
  it("rejects very long names", () => {
    const result = validateTokenName("x".repeat(81))
    expect(result.ok).toBe(false)
  })
})

describe("describeLastUsed", () => {
  const now = new Date("2026-12-02T12:00:00Z")
  it("says so when a token has never been used", () => {
    expect(describeLastUsed(null, now)).toBe("Never used")
  })
  it("uses relative time for recent use", () => {
    expect(describeLastUsed("2026-12-02T11:00:00Z", now)).toBe("Used 1 hour ago")
    expect(describeLastUsed("2026-11-29T12:00:00Z", now)).toBe("Used 3 days ago")
  })
  it("says 'just now' for the last minute", () => {
    expect(describeLastUsed("2026-12-02T11:59:40Z", now)).toBe("Used just now")
  })
})
