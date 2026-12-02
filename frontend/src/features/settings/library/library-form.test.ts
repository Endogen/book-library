import { describe, expect, it } from "vitest"
import { settingsSchema } from "@/lib/api/schemas"
import { draftFromSettings, moveColumn, settingsPatch, toggleColumn } from "./library-form"

const saved = settingsSchema.parse({ ui: { columns: ["cover", "title", "authors"], default_view: "shelf" }, currency: "EUR", locale: "en" })

describe("settingsPatch", () => {
  it("is null when nothing changed", () => {
    expect(settingsPatch(draftFromSettings(saved), saved)).toBeNull()
  })

  it("sends only the changed keys, nesting ui fields", () => {
    const draft = { ...draftFromSettings(saved), default_view: "list" as const, currency: "CHF" }
    expect(settingsPatch(draft, saved)).toEqual({ ui: { default_view: "list" }, currency: "CHF" })
  })

  it("treats a reordered column list as a change", () => {
    const draft = { ...draftFromSettings(saved), columns: ["title", "cover", "authors"] }
    expect(settingsPatch(draft, saved)).toEqual({ ui: { columns: ["title", "cover", "authors"] } })
  })
})

describe("toggleColumn", () => {
  it("appends a newly enabled column", () => {
    expect(toggleColumn(["title"], "rating", true)).toEqual(["title", "rating"])
  })
  it("removes a disabled one", () => {
    expect(toggleColumn(["title", "rating"], "rating", false)).toEqual(["title"])
  })
  it("never removes the title: a list without it is unreadable", () => {
    expect(toggleColumn(["title", "rating"], "title", false)).toEqual(["title", "rating"])
  })
  it("does not duplicate", () => {
    expect(toggleColumn(["title"], "title", true)).toEqual(["title"])
  })
})

describe("moveColumn", () => {
  it("moves up and down within bounds", () => {
    expect(moveColumn(["a", "b", "c"], "c", -1)).toEqual(["a", "c", "b"])
    expect(moveColumn(["a", "b", "c"], "a", 1)).toEqual(["b", "a", "c"])
  })
  it("is a no-op at the edges", () => {
    expect(moveColumn(["a", "b"], "a", -1)).toEqual(["a", "b"])
    expect(moveColumn(["a", "b"], "b", 1)).toEqual(["a", "b"])
  })
})
