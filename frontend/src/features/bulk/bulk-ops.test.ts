import { describe, expect, it, vi } from "vitest"
import { CONFIRM_PHRASE, MAX_BULK_IDS, TYPED_CONFIRM_ABOVE, chunk, deletePolicy, describeDeleteTotals, describeTagTotals, inBulkParts, mapLimit, parseTagInput, raceAbort, sumTagReplies } from "./bulk-ops"

describe("parseTagInput", () => {
  it("splits on commas, trims, drops blanks and duplicates (case-insensitive, first spelling wins)", () => {
    expect(parseTagInput(" signed, to-lend ,, Signed,gift ")).toEqual(["signed", "to-lend", "gift"])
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

describe("bulk requests", () => {
  it("splits ids into API-sized parts and sends them one after another", async () => {
    const ids = Array.from({ length: MAX_BULK_IDS * 2 + 3 }, (_, i) => `id-${i}`)
    expect(chunk(ids, MAX_BULK_IDS).map((part) => part.length)).toEqual([MAX_BULK_IDS, MAX_BULK_IDS, 3])
    let inFlight = 0
    const sizes = await inBulkParts(ids, async (part) => {
      inFlight++
      expect(inFlight).toBe(1)
      await new Promise((r) => setTimeout(r, 1))
      inFlight--
      return part.length
    })
    expect(sizes).toEqual([MAX_BULK_IDS, MAX_BULK_IDS, 3])
  })

  it("adds up the replies of every part", () => {
    expect(sumTagReplies([{ changed: 2, unchanged: 1, missing: ["x"] }, { changed: 1, unchanged: 0, missing: [] }])).toEqual({ changed: 3, unchanged: 1, missing: 1 })
  })
})

describe("outcome messages", () => {
  it("says how many changed and how many already matched", () => {
    expect(describeTagTotals("Tagged", { changed: 3, unchanged: 0, missing: 0 })).toBe("Tagged 3 books.")
    expect(describeTagTotals("Untagged", { changed: 1, unchanged: 2, missing: 0 })).toBe("Untagged 1 book. 2 already matched.")
  })
  it("mentions books deleted meanwhile", () => {
    expect(describeTagTotals("Tagged", { changed: 1, unchanged: 0, missing: 2 })).toBe("Tagged 1 book. 2 books no longer existed.")
    expect(describeDeleteTotals(4, 1)).toBe("Deleted 4 books. 1 book no longer existed.")
  })
})
