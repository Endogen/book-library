import { describe, expect, it } from "vitest"
import { NO_COVER, coverFileProblem, existingCover, isHttpUrl, remoteCover, sameCover } from "./cover"

describe("cover state", () => {
  it("compares covers by what they point at", () => {
    expect(sameCover(existingCover("a"), existingCover("a"))).toBe(true)
    expect(sameCover(existingCover("a"), existingCover("b"))).toBe(false)
    expect(sameCover(remoteCover("https://x/y.jpg"), existingCover("a"))).toBe(false)
    expect(sameCover(NO_COVER, existingCover(null))).toBe(true)
  })
  it("rejects non-pictures", () => {
    expect(coverFileProblem(new File(["x"], "a.pdf", { type: "application/pdf" }))).toMatch(/not a picture/)
    expect(coverFileProblem(new File(["x"], "a.png", { type: "image/png" }))).toBeNull()
  })
  it("recognises web addresses", () => {
    expect(isHttpUrl(" https://covers.openlibrary.org/b/id/1-L.jpg ")).toBe(true)
    expect(isHttpUrl("ftp://x")).toBe(false)
    expect(isHttpUrl("not a url")).toBe(false)
  })
})
