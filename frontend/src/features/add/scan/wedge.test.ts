import { describe, expect, it, vi } from "vitest"
import { createWedgeDetector, type WedgeDetector } from "./wedge"

/** Types `text` with `gap` ms between keys starting at `start`; returns the time after the last key. */
function type(detector: WedgeDetector, text: string, gap: number, start = 0, enter = true): { end: number; consumed: boolean } {
  let at = start
  let consumed = false
  for (const key of text) {
    consumed = detector.handle({ key, at })
    at += gap
  }
  if (enter) consumed = detector.handle({ key: "Enter", at })
  return { end: at, consumed }
}

describe("keyboard wedge detector", () => {
  it("emits a fast burst ended by Enter and asks to swallow the Enter", () => {
    const onScan = vi.fn()
    const d = createWedgeDetector({ onScan })
    const { consumed } = type(d, "9780441478125", 12)
    expect(onScan).toHaveBeenCalledWith("9780441478125")
    expect(consumed).toBe(true)
  })

  it("ignores human typing speed", () => {
    const onScan = vi.fn()
    const d = createWedgeDetector({ onScan })
    const { consumed } = type(d, "9780441478125", 180)
    expect(onScan).not.toHaveBeenCalled()
    expect(consumed).toBe(false)
  })

  it("ignores bursts that are too short", () => {
    const onScan = vi.fn()
    type(createWedgeDetector({ onScan }), "12345", 10)
    expect(onScan).not.toHaveBeenCalled()
  })

  it("drops leading human-typed characters and keeps the fast tail", () => {
    const onScan = vi.fn()
    const d = createWedgeDetector({ onScan })
    d.handle({ key: "7", at: 0 })
    d.handle({ key: "7", at: 1000 })
    type(d, "9780441478125", 10, 2000)
    expect(onScan).toHaveBeenCalledWith("9780441478125")
  })

  it("accepts a trailing X (ISBN-10) in either case", () => {
    const onScan = vi.fn()
    type(createWedgeDetector({ onScan }), "080442957x", 10)
    expect(onScan).toHaveBeenCalledWith("080442957X".toLowerCase())
  })

  it("is not broken by Shift keydowns, but by other keys", () => {
    const onScan = vi.fn()
    const d = createWedgeDetector({ onScan })
    d.handle({ key: "9", at: 0 })
    d.handle({ key: "Shift", at: 5 })
    type(d, "78044117", 5, 10)
    expect(onScan).toHaveBeenCalledWith("978044117")
    onScan.mockClear()
    d.handle({ key: "9", at: 2000 })
    d.handle({ key: "a", at: 2005 })
    type(d, "7804", 5, 2010)
    expect(onScan).not.toHaveBeenCalled()
  })

  it("resets between scans", () => {
    const onScan = vi.fn()
    const d = createWedgeDetector({ onScan })
    const first = type(d, "9780441478125", 10)
    type(d, "9780141439518", 10, first.end + 500)
    expect(onScan.mock.calls.map((c) => c[0])).toEqual(["9780441478125", "9780141439518"])
  })
})
