import { describe, expect, it } from "vitest"
import { DEFAULT_TAB, SETTINGS_TABS, TAB_INFO, parseTab } from "./tabs"

describe("parseTab", () => {
  it.each(SETTINGS_TABS)("accepts %s", (tab) => expect(parseTab(tab)).toBe(tab))
  it("falls back to the first tab for junk or missing values", () => {
    expect(parseTab("nope")).toBe(DEFAULT_TAB)
    expect(parseTab(null)).toBe(DEFAULT_TAB)
    expect(parseTab(undefined)).toBe(DEFAULT_TAB)
  })
  it("describes every tab exactly once", () => {
    expect(TAB_INFO.map((t) => t.id)).toEqual([...SETTINGS_TABS])
  })
})
