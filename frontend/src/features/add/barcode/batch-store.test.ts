import { describe, expect, it } from "vitest"
import { bookCandidateSchema } from "@/lib/api/schemas/lookup"
import { batchReducer, loadTray, saveTray, savable, summarize, type BatchItem } from "./batch-store"

const candidate = bookCandidateSchema.parse({ title: "Piranesi", provider: "openlibrary" })
const run = (...actions: Parameters<typeof batchReducer>[1][]) => actions.reduce(batchReducer, [] as BatchItem[])

describe("batch tray reducer", () => {
  it("queues a code once and newest first", () => {
    const items = run({ type: "add", code: "1" }, { type: "add", code: "2" }, { type: "add", code: "1" })
    expect(items.map((i) => i.code)).toEqual(["2", "1"])
    expect(items.every((i) => i.status === "looking")).toBe(true)
  })
  it("follows a hit, a duplicate, a miss and a failure", () => {
    const items = run(
      { type: "add", code: "a" }, { type: "add", code: "b" }, { type: "add", code: "c" }, { type: "add", code: "d" },
      { type: "found", code: "a", candidate, duplicateId: null },
      { type: "found", code: "b", candidate, duplicateId: "x" },
      { type: "missing", code: "c", duplicateId: null },
      { type: "failed", code: "d", message: "timeout" },
    )
    expect(summarize(items)).toMatchObject({ found: 1, duplicate: 1, missing: 1, failed: 1, looking: 0 })
    expect(savable(items).map((i) => i.code)).toEqual(["a"])
  })
  it("saves, errors and retries", () => {
    let items = run({ type: "add", code: "a" }, { type: "found", code: "a", candidate, duplicateId: null }, { type: "saving", code: "a" })
    expect(items[0].status).toBe("saving")
    items = batchReducer(items, { type: "error", code: "a", message: "boom" })
    expect(savable(items)).toHaveLength(1)
    items = batchReducer(items, { type: "saved", code: "a", bookId: "b1" })
    expect(items[0]).toMatchObject({ status: "saved", bookId: "b1" })
    expect(batchReducer(items, { type: "clear-saved" })).toEqual([])
    expect(batchReducer(batchReducer(items, { type: "retry", code: "a" }), { type: "remove", code: "a" })).toEqual([])
  })
  it("persists across reloads and restarts interrupted saves", () => {
    saveTray(run({ type: "add", code: "a" }, { type: "found", code: "a", candidate, duplicateId: null }, { type: "saving", code: "a" }))
    expect(loadTray()[0].status).toBe("found")
    saveTray([])
    expect(loadTray()).toEqual([])
  })
})
