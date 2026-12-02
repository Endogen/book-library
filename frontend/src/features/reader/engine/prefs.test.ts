import { describe, expect, it } from "vitest"
import { DEFAULT_PREFS, FONT_SIZE, LINE_HEIGHT, THEMES, THEME_IDS, contrastRatio, parsePrefs, prefsReducer } from "./prefs"

describe("prefsReducer", () => {
  it("steps and clamps the font size", () => {
    expect(prefsReducer(DEFAULT_PREFS, { type: "fontSize", delta: 2 }).fontSize).toBe(20)
    expect(prefsReducer({ ...DEFAULT_PREFS, fontSize: FONT_SIZE.max }, { type: "fontSize", delta: 1 }).fontSize).toBe(FONT_SIZE.max)
    expect(prefsReducer({ ...DEFAULT_PREFS, fontSize: FONT_SIZE.min }, { type: "fontSize", delta: -1 }).fontSize).toBe(FONT_SIZE.min)
    expect(prefsReducer(DEFAULT_PREFS, { type: "setFontSize", value: 99 }).fontSize).toBe(FONT_SIZE.max)
  })

  it("steps line height without float drift", () => {
    let s = DEFAULT_PREFS
    for (let i = 0; i < 3; i++) s = prefsReducer(s, { type: "lineHeight", delta: 1 })
    expect(s.lineHeight).toBe(1.9)
    for (let i = 0; i < 20; i++) s = prefsReducer(s, { type: "lineHeight", delta: 1 })
    expect(s.lineHeight).toBe(LINE_HEIGHT.max)
  })

  it("sets family and theme and resets typography but keeps the theme", () => {
    let s = prefsReducer(DEFAULT_PREFS, { type: "family", value: "easy" })
    s = prefsReducer(s, { type: "theme", value: "night" })
    s = prefsReducer(s, { type: "fontSize", delta: 5 })
    expect(s).toMatchObject({ family: "easy", theme: "night", fontSize: 23 })
    expect(prefsReducer(s, { type: "reset" })).toEqual({ ...DEFAULT_PREFS, theme: "night" })
  })
})

describe("parsePrefs", () => {
  it("keeps valid fields, clamps numbers and defaults garbage", () => {
    expect(parsePrefs({ fontSize: 22, family: "sans", lineHeight: 5, theme: "sepia" })).toEqual({ fontSize: 22, family: "sans", lineHeight: LINE_HEIGHT.max, theme: "sepia" })
    expect(parsePrefs({ fontSize: "big", family: "comic", theme: 3 })).toEqual(DEFAULT_PREFS)
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS)
    expect(parsePrefs("x")).toEqual(DEFAULT_PREFS)
  })
})

describe("reading themes", () => {
  it.each(THEME_IDS)("%s meets WCAG AA for body text, secondary text and links", (id) => {
    const t = THEMES[id]
    expect(contrastRatio(t.ink, t.page)).toBeGreaterThanOrEqual(7)
    expect(contrastRatio(t.muted, t.page)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(t.accent, t.page)).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(t.ink, t.mark)).toBeGreaterThanOrEqual(4.5)
  })
  it("computes known ratios", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 0)
    expect(contrastRatio("#777777", "#777777")).toBeCloseTo(1)
  })
})
