import { describe, expect, it } from "vitest"
import { clearDraft, hasContent, loadDraft, saveDraft } from "./draft"
import { EMPTY_VALUES } from "./model"

describe("drafts", () => {
  it("round-trips a draft and fills missing fields from the blank form", () => {
    saveDraft("manual", { ...EMPTY_VALUES, title: "Dune", tags: ["sf"] })
    expect(loadDraft("manual")?.values).toMatchObject({ title: "Dune", tags: ["sf"], read_status: "unread" })
  })
  it("does not keep a blank form and removes an emptied draft", () => {
    saveDraft("manual", { ...EMPTY_VALUES, title: "x" })
    saveDraft("manual", EMPTY_VALUES)
    expect(loadDraft("manual")).toBeNull()
    expect(hasContent(EMPTY_VALUES)).toBe(false)
  })
  it("expires old drafts and survives corrupt storage", () => {
    saveDraft("manual", { ...EMPTY_VALUES, title: "old" }, 0)
    expect(loadDraft("manual", 15 * 24 * 3600 * 1000)).toBeNull()
    window.localStorage.setItem("codex.draft.manual", "{not json")
    expect(loadDraft("manual")).toBeNull()
  })
  it("clears", () => {
    saveDraft("manual", { ...EMPTY_VALUES, title: "x" })
    clearDraft("manual")
    expect(loadDraft("manual")).toBeNull()
  })
})
