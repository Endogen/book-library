import { describe, expect, it } from "vitest"
import { MIN_PASSWORD, passwordStrength, validatePasswordChange } from "./password-rules"

describe("validatePasswordChange", () => {
  it("accepts a valid change", () => {
    expect(validatePasswordChange({ current: "old-password", next: "a-better-one", confirm: "a-better-one" })).toEqual({})
  })
  it("requires the current password", () => {
    expect(validatePasswordChange({ current: "", next: "a-better-one", confirm: "a-better-one" }).current).toMatch(/current password/i)
  })
  it(`enforces the backend minimum of ${MIN_PASSWORD} characters`, () => {
    expect(validatePasswordChange({ current: "x", next: "short", confirm: "short" }).next).toMatch(String(MIN_PASSWORD))
  })
  it("refuses to reuse the current password", () => {
    expect(validatePasswordChange({ current: "same-password", next: "same-password", confirm: "same-password" }).next).toMatch(/different/i)
  })
  it("requires the confirmation to match", () => {
    expect(validatePasswordChange({ current: "x", next: "a-better-one", confirm: "a-better-two" }).confirm).toMatch(/match/i)
  })
})

describe("passwordStrength", () => {
  it("scores by length and variety, never above 4", () => {
    expect(passwordStrength("")).toBe(0)
    expect(passwordStrength("short")).toBe(1)
    expect(passwordStrength("plainword")).toBe(2)
    expect(passwordStrength("twelvecharsx")).toBe(3)
    expect(passwordStrength("Longer-Passphrase 42!")).toBe(4)
  })
})
