import { describe, expect, it } from "vitest"
import {
  clothFor,
  contrastText,
  hashString,
  imageSrc,
  shade,
  titleScale,
} from "./book-visuals"

describe("imageSrc", () => {
  it("builds thumbnail urls against the image route", () => {
    expect(imageSrc("abc", 320)).toBe("/api/v1/images/abc?w=320")
    expect(imageSrc("abc")).toBe("/api/v1/images/abc")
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
  it("titleScale shrinks for long titles", () => {
    expect(titleScale("Dune")).toBeGreaterThan(titleScale("The Hitchhiker's Guide to the Galaxy: a very long subtitle indeed"))
  })
})
