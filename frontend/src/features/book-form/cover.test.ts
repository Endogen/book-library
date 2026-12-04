import { describe, expect, it, vi } from "vitest"
import { NO_COVER, coverFileProblem, existingCover, fileCover, isHttpUrl, releaseCover, remoteCover, sameCover } from "./cover"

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

describe("file covers and their object URLs", () => {
  it("creates and frees its own URL", () => {
    const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:own")
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const cover = fileCover(new Blob(["x"]))
    expect(create).toHaveBeenCalledTimes(1)
    releaseCover(cover)
    expect(revoke).toHaveBeenCalledWith("blob:own")
    vi.restoreAllMocks()
  })

  it("borrows a URL the caller already holds and never revokes it", () => {
    const create = vi.spyOn(URL, "createObjectURL")
    const revoke = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {})
    const cover = fileCover(new Blob(["x"]), "photo.jpg", "blob:photo")
    expect(cover).toMatchObject({ kind: "file", previewUrl: "blob:photo", name: "photo.jpg" })
    releaseCover(cover)
    expect(create).not.toHaveBeenCalled()
    expect(revoke).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })
})
