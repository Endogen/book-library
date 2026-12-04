import { renderHook } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"
import { useCoverOptions } from "./photo-review"

afterEach(() => vi.restoreAllMocks())

describe("the photo review's cover options", () => {
  it("shows the photo through the flow's own object URL instead of minting one that is never revoked", () => {
    const create = vi.spyOn(URL, "createObjectURL")
    const photo = { file: new File(["x"], "cover.jpg", { type: "image/jpeg" }), url: "blob:flow-photo" }
    const { result } = renderHook(() => useCoverOptions(null, photo, ""))
    expect(create).not.toHaveBeenCalled()
    expect(result.current.initial).toMatchObject({ kind: "file", previewUrl: "blob:flow-photo", borrowed: true })
  })
})
