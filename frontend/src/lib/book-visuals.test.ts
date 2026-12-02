import { describe, expect, it } from "vitest"
import {
  clothFor,
  contrastText,
  hashString,
  imageSrc,
  imageSrcSet,
  initialsOf,
  shade,
  spineMetrics,
  titleScale,
} from "./book-visuals"

describe("imageSrc / imageSrcSet", () => {
  it("builds thumbnail urls against the image route", () => {
    expect(imageSrc("abc", 320)).toBe("/api/v1/images/abc?w=320")
    expect(imageSrc("abc")).toBe("/api/v1/images/abc")
  })
  it("builds a srcset with width descriptors", () => {
    expect(imageSrcSet("abc", [160, 320])).toBe("/api/v1/images/abc?w=160 160w, /api/v1/images/abc?w=320 320w")
  })
})

describe("colour helpers", () => {
  it("shade lightens and darkens hex colours", () => {
    expect(shade("#808080", 0.5)).toBe("#c0c0c0")
    expect(shade("#808080", -0.5)).toBe("#404040")
  })
  it("picks readable text colour", () => {
    expect(contrastText("#1b1612")).toBe("light")
    expect(contrastText("#f4ecdc")).toBe("dark")
  })
  it("tolerates short and invalid hex", () => {
    expect(shade("#fff", -1)).toBe("#000000")
    expect(clothFor({ title: "x", spine_color: "not-a-colour" }).base).toMatch(/^#[0-9a-f]{6}$/)
  })
})

describe("clothFor", () => {
  it("uses the book's spine colour when valid", () => {
    expect(clothFor({ title: "Dune", spine_color: "#6e1f2a" }).base).toBe("#6e1f2a")
  })
  it("derives a stable cloth from the title otherwise", () => {
    const a = clothFor({ title: "Dune", spine_color: null })
    const b = clothFor({ title: "Dune", spine_color: null })
    expect(a).toEqual(b)
    expect(clothFor({ title: "Emma", spine_color: null }).base).not.toBe("")
  })
})

describe("misc", () => {
  it("hashString is deterministic and unsigned", () => {
    expect(hashString("x")).toBe(hashString("x"))
    expect(hashString("x")).toBeGreaterThanOrEqual(0)
  })
  it("initials come from the first two words", () => {
    expect(initialsOf("The Name of the Rose")).toBe("TN")
  })
  it("titleScale shrinks for long titles", () => {
    expect(titleScale("Dune")).toBeGreaterThan(titleScale("The Hitchhiker's Guide to the Galaxy: a very long subtitle indeed"))
  })
  it("spineMetrics prefers thickness_mm, falls back to page count, then a default", () => {
    expect(spineMetrics({ dimensions: { height_mm: 200, width_mm: 130, thickness_mm: 30 }, page_count: 100 }, 2)).toEqual({ width: 60, height: 400 })
    expect(spineMetrics({ dimensions: null, page_count: 400 }, 1).width).toBeGreaterThan(spineMetrics({ dimensions: null, page_count: 100 }, 1).width)
    expect(spineMetrics({ dimensions: null, page_count: null }, 1).height).toBeGreaterThan(0)
  })
})
