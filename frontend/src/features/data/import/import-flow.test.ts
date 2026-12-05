import { describe, expect, it } from "vitest"
import { importResultSchema } from "@/lib/api/schemas"
import { checkImportFile } from "./file-check"
import { canConfirm, canPreview, initialFlow, reduceFlow, type FlowState } from "./import-flow"

const file = (name = "library.codex", size = 1024) => new File([new Uint8Array(size)], name)
const preview = (over = {}) => importResultSchema.parse({ dry_run: true, imported: 2, ...over })
const run = (state: FlowState, ...actions: Parameters<typeof reduceFlow>[1][]) => actions.reduce(reduceFlow, state)

describe("import flow", () => {
  it("starts empty: nothing can be previewed or confirmed", () => {
    expect(initialFlow.phase).toBe("idle")
    expect(canPreview(initialFlow)).toBe(false)
    expect(canConfirm(initialFlow)).toBe(false)
  })

  it("choosing a file makes a preview possible, but not yet a confirm (the dry run is mandatory)", () => {
    const s = run(initialFlow, { type: "pick", file: file() })
    expect(s.phase).toBe("ready")
    expect(canPreview(s)).toBe(true)
    expect(canConfirm(s)).toBe(false)
  })

  it("a successful dry run unlocks the confirmation", () => {
    const s = run(initialFlow, { type: "pick", file: file() }, { type: "preview-start" }, { type: "preview-ok", result: preview() })
    expect(s.phase).toBe("previewed")
    expect(canConfirm(s)).toBe(true)
  })

  it("a dry run that would change nothing cannot be confirmed", () => {
    const s = run(initialFlow, { type: "pick", file: file() }, { type: "preview-ok", result: preview({ imported: 0, skipped: 5 }) })
    expect(canConfirm(s)).toBe(false)
  })

  it("a backup whose books are all here but whose wishes are new can be confirmed", () => {
    const s = run(initialFlow, { type: "pick", file: file() }, { type: "preview-ok", result: preview({ imported: 0, skipped: 5, wishlist: { imported: 2 } }) })
    expect(canConfirm(s)).toBe(true)
  })

  it("changing an option after the preview throws the preview away: it described a different import", () => {
    const previewed = run(initialFlow, { type: "pick", file: file() }, { type: "preview-ok", result: preview() })
    const changed = reduceFlow(previewed, { type: "option", patch: { strategy: "update" } })
    expect(changed.phase).toBe("ready")
    expect(changed.preview).toBeNull()
    expect(canConfirm(changed)).toBe(false)
    expect(changed.options.strategy).toBe("update")
  })

  it("changing the file throws the preview away too", () => {
    const previewed = run(initialFlow, { type: "pick", file: file("a.codex") }, { type: "preview-ok", result: preview() })
    const other = reduceFlow(previewed, { type: "pick", file: file("b.codex") })
    expect(other.preview).toBeNull()
    expect(other.file?.name).toBe("b.codex")
  })

  it("importing then finishing keeps the result and goes to done", () => {
    const final = importResultSchema.parse({ imported: 2 })
    const s = run(
      initialFlow,
      { type: "pick", file: file() },
      { type: "preview-ok", result: preview() },
      { type: "import-start" },
      { type: "progress", progress: { phase: "uploading", loaded: 1, total: 2, fraction: 0.5 } },
      { type: "import-ok", result: final },
    )
    expect(s.phase).toBe("done")
    expect(s.result).toEqual(final)
    expect(s.progress).toBeNull()
  })

  it("a failed dry run returns to ready with the message, file kept", () => {
    const s = run(initialFlow, { type: "pick", file: file() }, { type: "preview-start" }, { type: "fail", error: "Not a Codex archive" })
    expect(s.phase).toBe("ready")
    expect(s.error).toBe("Not a Codex archive")
    expect(s.file).not.toBeNull()
  })

  it("a failed real import goes back to the preview so the owner can retry", () => {
    const s = run(
      initialFlow,
      { type: "pick", file: file() },
      { type: "preview-ok", result: preview() },
      { type: "import-start" },
      { type: "fail", error: "Server error" },
    )
    expect(s.phase).toBe("previewed")
    expect(s.error).toBe("Server error")
  })

  it("rejecting a file keeps the current state and reports why", () => {
    const s = reduceFlow(initialFlow, { type: "reject", reason: "Only .codex files" })
    expect(s.phase).toBe("idle")
    expect(s.fileError).toBe("Only .codex files")
  })

  it("reset returns to the start but remembers the owner's option choices", () => {
    const s = run(initialFlow, { type: "option", patch: { strategy: "update" } }, { type: "pick", file: file() }, { type: "reset" })
    expect(s.phase).toBe("idle")
    expect(s.file).toBeNull()
    expect(s.options.strategy).toBe("update")
  })
})

describe("checkImportFile", () => {
  it("accepts .codex (and .zip, which is what it is) for archives", () => {
    expect(checkImportFile(file("backup.codex"), "codex")).toEqual({ ok: true })
    expect(checkImportFile(file("BACKUP.CODEX"), "codex")).toEqual({ ok: true })
    expect(checkImportFile(file("backup.zip"), "codex")).toEqual({ ok: true })
  })
  it("rejects other extensions with a helpful message", () => {
    const result = checkImportFile(file("notes.txt"), "codex")
    expect(result.ok).toBe(false)
    expect(result).toMatchObject({ error: expect.stringContaining(".codex") })
  })
  it("accepts .csv and .txt-less csv for the CSV importer only", () => {
    expect(checkImportFile(file("goodreads_library_export.csv"), "csv")).toEqual({ ok: true })
    expect(checkImportFile(file("x.codex"), "csv").ok).toBe(false)
  })
  it("rejects empty files", () => {
    const result = checkImportFile(file("empty.codex", 0), "codex")
    expect(result).toMatchObject({ ok: false, error: expect.stringMatching(/empty/i) })
  })
  it("warns, but does not block, above the default server limit", () => {
    const big = { name: "huge.codex", size: 300 * 1024 * 1024 } as File
    expect(checkImportFile(big, "codex")).toMatchObject({ ok: true, warning: expect.stringContaining("200 MB") })
  })
})
