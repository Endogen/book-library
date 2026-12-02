import { afterEach, describe, expect, it, vi } from "vitest"
import { copyText } from "./clipboard"

afterEach(() => vi.unstubAllGlobals())

describe("copyText", () => {
  it("uses the async Clipboard API when present", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    vi.stubGlobal("navigator", { clipboard: { writeText } })
    await expect(copyText("hello")).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith("hello")
  })

  it("falls back to execCommand when the API rejects or is missing", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } })
    const exec = vi.fn().mockReturnValue(true)
    Object.defineProperty(document, "execCommand", { value: exec, configurable: true })
    await expect(copyText("hello")).resolves.toBe(true)
    expect(exec).toHaveBeenCalledWith("copy")
    expect(document.querySelector("textarea")).toBeNull()
  })

  it("reports failure when both paths fail", async () => {
    vi.stubGlobal("navigator", {})
    Object.defineProperty(document, "execCommand", { value: vi.fn().mockReturnValue(false), configurable: true })
    await expect(copyText("x")).resolves.toBe(false)
  })
})
