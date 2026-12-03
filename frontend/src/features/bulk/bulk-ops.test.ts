import { describe, expect, it, vi } from "vitest"
import { CONFIRM_PHRASE, TYPED_CONFIRM_ABOVE, applyTagEdit, deletePolicy, mapLimit, parseTagInput, raceAbort, summariseOutcome } from "./bulk-ops"

describe("parseTagInput", () => {
  it("splits on commas, trims, drops blanks and duplicates (case-insensitive, first spelling wins)", () => {
    expect(parseTagInput(" signed, to-lend ,, Signed,gift ")).toEqual(["signed", "to-lend", "gift"])
  })
})

describe("applyTagEdit", () => {
  it("adds without duplicating and keeps existing order", () => {
    expect(applyTagEdit(["a", "b"], { add: ["b", "c"] })).toEqual(["a", "b", "c"])
  })
  it("removes case-insensitively", () => {
    expect(applyTagEdit(["Gift", "keep"], { remove: ["gift"] })).toEqual(["keep"])
  })
  it("returns null when nothing changes so no request is sent", () => {
    expect(applyTagEdit(["a"], { add: ["a"] })).toBeNull()
    expect(applyTagEdit(["a"], { remove: ["zzz"] })).toBeNull()
  })
})

describe("deletePolicy", () => {
  it(`asks for a simple confirmation up to ${TYPED_CONFIRM_ABOVE} books`, () => {
    expect(deletePolicy(1)).toEqual({ requiresTyping: false, phrase: CONFIRM_PHRASE })
    expect(deletePolicy(TYPED_CONFIRM_ABOVE).requiresTyping).toBe(false)
  })
  it("demands the typed phrase above the threshold", () => {
    expect(deletePolicy(TYPED_CONFIRM_ABOVE + 1).requiresTyping).toBe(true)
  })
})

describe("mapLimit", () => {
  it("never runs more than `limit` tasks at once and keeps result order", async () => {
    let running = 0
    let peak = 0
    const results = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      running++
      peak = Math.max(peak, running)
      await new Promise((r) => setTimeout(r, 5))
      running--
      return n * 2
    })
    expect(peak).toBeLessThanOrEqual(3)
    expect(results.map((r) => (r.ok ? r.value : null))).toEqual([2, 4, 6, 8, 10, 12, 14])
  })

  it("isolates failures: one rejection does not stop the others", async () => {
    const results = await mapLimit(["a", "boom", "c"], 2, async (s) => {
      if (s === "boom") throw new Error("nope")
      return s
    })
    expect(results.map((r) => r.ok)).toEqual([true, false, true])
  })
})

describe("mapLimit with an abort signal", () => {
  const aborted = { name: "AbortError" }

  it("stops starting work once aborted and rejects with an AbortError", async () => {
    const controller = new AbortController()
    const started: number[] = []
    const run = mapLimit([1, 2, 3, 4, 5, 6], 2, async (n) => {
      started.push(n)
      if (n === 2) controller.abort()
      return n
    }, controller.signal)
    await expect(run).rejects.toMatchObject(aborted)
    expect(started).toEqual([1, 2])
  })

  it("does not start anything when the signal is already aborted", async () => {
    const controller = new AbortController()
    controller.abort()
    const fn = vi.fn(async (n: number) => n)
    await expect(mapLimit([1, 2], 2, fn, controller.signal)).rejects.toMatchObject(aborted)
    expect(fn).not.toHaveBeenCalled()
  })

  it("behaves exactly as before when the signal is never aborted", async () => {
    const results = await mapLimit([1, 2, 3], 2, async (n) => n + 1, new AbortController().signal)
    expect(results.map((r) => (r.ok ? r.value : null))).toEqual([2, 3, 4])
  })
})

describe("raceAbort", () => {
  it("settles with the abort as soon as the signal fires, without waiting for the work", async () => {
    const controller = new AbortController()
    const never = new Promise<number>(() => undefined)
    const raced = raceAbort(never, controller.signal)
    controller.abort()
    await expect(raced).rejects.toMatchObject({ name: "AbortError" })
  })

  it("passes the value through when nothing aborts", async () => {
    await expect(raceAbort(Promise.resolve(7), new AbortController().signal)).resolves.toBe(7)
  })
})

describe("summariseOutcome", () => {
  it("reports total success", () => {
    expect(summariseOutcome("Deleted", "deleted", [{ ok: true, value: 1 }])).toEqual({ ok: true, message: "Deleted 1 book." })
  })
  it("reports partial failure with the first error message", () => {
    const outcome = summariseOutcome("Tagged", "tagged", [
      { ok: true, value: 1 },
      { ok: false, error: new Error("Book not found") },
    ])
    expect(outcome.ok).toBe(false)
    expect(outcome.message).toBe("1 of 2 books could not be tagged: Book not found")
  })
})
