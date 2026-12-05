import { describe, expect, it } from "vitest"
import { importResultSchema, type ImportResult } from "@/lib/api/schemas"
import { actionLabel, errorReportText, previewRows, summariseImport } from "./import-result"

const result = (over: Partial<ImportResult> = {}): ImportResult => importResultSchema.parse(over)

describe("summariseImport", () => {
  it("phrases a dry run in the conditional so nobody thinks it already happened", () => {
    const s = summariseImport(result({ imported: 12, updated: 3, skipped: 5, dry_run: true }))
    expect(s.headline).toBe("This would add 12 books, update 3 and skip 5.")
    expect(s.tone).toBe("success")
  })

  it("phrases a real import in the past tense", () => {
    const s = summariseImport(result({ imported: 1, skipped: 0, updated: 0 }))
    expect(s.headline).toBe("Imported 1 book.")
  })

  it("flags a clean no-op as already up to date", () => {
    const s = summariseImport(result({ skipped: 4 }))
    expect(s.headline).toBe("Nothing new: all 4 books are already in the library.")
    expect(s.tone).toBe("neutral")
    expect(s.nothingToDo).toBe(true)
  })

  it("is a warning when rejected records accompany successes, and danger when nothing succeeded", () => {
    const mixed = summariseImport(result({ imported: 2, errors: [{ line: 4, message: "bad" }] }))
    expect(mixed.tone).toBe("warning")
    const failed = summariseImport(result({ errors: [{ line: 1, message: "bad" }] }))
    expect(failed.tone).toBe("danger")
    expect(failed.headline).toBe("Nothing could be imported: 1 record was rejected.")
  })

  it("lists the tiles that matter with their counts, hiding zero-valued problem tiles", () => {
    const s = summariseImport(result({ imported: 2, conflicts: [{ title: "T", reason: "r", existing_id: null }] }))
    expect(s.tiles.map((t) => [t.key, t.value])).toEqual([
      ["imported", 2],
      ["updated", 0],
      ["skipped", 0],
      ["conflicts", 1],
    ])
  })

  it("mentions imported settings for whole-library archives", () => {
    const s = summariseImport(result({ imported: 1, settings_imported: { settings: 3, providers: 2, dashboards: 5 } }))
    expect(s.settingsNote).toBe("Also restored settings (3), providers (2) and dashboards (5).")
  })

  it("uses the conditional for dry runs", () => {
    const s = summariseImport(result({ imported: 1, dry_run: true, settings_imported: { settings: 1 } }))
    expect(s.settingsNote).toBe("Would also restore settings (1).")
  })

  it("says what happened to the wishlist an archive carried", () => {
    expect(summariseImport(result({ imported: 1, wishlist: { imported: 3, updated: 1, skipped: 2 } })).wishlistNote).toBe("Wishlist: added 3, updated 1, skipped 2.")
    expect(summariseImport(result({ dry_run: true, wishlist: { imported: 1, updated: 0, skipped: 0 } })).wishlistNote).toBe("Wishlist: would add 1.")
    expect(summariseImport(result({ imported: 1, wishlist: { imported: 0, updated: 0, skipped: 0 } })).wishlistNote).toBeNull()
    expect(summariseImport(result({ imported: 1 })).wishlistNote).toBeNull()
  })

  it("does not call a backup with only new wishes 'nothing new'", () => {
    const s = summariseImport(result({ skipped: 4, wishlist: { imported: 2, updated: 0, skipped: 0 } }))
    expect(s.headline).toBe("Every book is in the library already.")
    expect(s.nothingToDo).toBe(false)
  })

  it("has no settings note when none were restored", () => {
    expect(summariseImport(result({ imported: 1 })).settingsNote).toBeNull()
    expect(summariseImport(result({ imported: 1, settings_imported: { settings: 0 } })).settingsNote).toBeNull()
  })
})

describe("previewRows", () => {
  it("joins authors and orders by source line", () => {
    const rows = previewRows(
      result({
        dry_run: true,
        items_preview: [
          { line: 3, title: "B", authors: ["X", "Y"], barcode: null, action: "skip" },
          { line: 1, title: "A", authors: [], barcode: "9780451524935", action: "import" },
        ],
      }),
    )
    expect(rows.map((r) => r.line)).toEqual([1, 3])
    expect(rows[1].authors).toBe("X, Y")
    expect(rows[0].authors).toBe("Unknown author")
  })

  it("is empty when the server sent no preview", () => {
    expect(previewRows(result())).toEqual([])
  })
})

describe("actionLabel", () => {
  it.each([
    ["import", "Add"],
    ["update", "Update"],
    ["skip", "Skip"],
  ] as const)("%s", (action, label) => expect(actionLabel(action)).toBe(label))
})

describe("errorReportText", () => {
  it("lists every rejection, warning and conflict with line numbers", () => {
    const text = errorReportText(
      result({
        errors: [{ line: 7, message: "title: required" }],
        warnings: [{ line: 9, message: "cover missing" }],
        conflicts: [{ title: "Dune", reason: "same barcode", existing_id: "abc" }],
      }),
      "library.codex",
    )
    expect(text).toContain("library.codex")
    expect(text).toContain("Line 7: title: required")
    expect(text).toContain("Line 9: cover missing")
    expect(text).toContain("Dune - same barcode (existing book abc)")
    expect(text.indexOf("Rejected")).toBeLessThan(text.indexOf("Warnings"))
  })

  it("omits empty sections", () => {
    const text = errorReportText(result({ errors: [{ line: 1, message: "x" }] }), "a.csv")
    expect(text).not.toContain("Warnings")
    expect(text).not.toContain("Conflicts")
  })
})
