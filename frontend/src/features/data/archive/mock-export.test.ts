import { describe, expect, it } from "vitest"
import { createMockApi } from "../../../../fixtures/mock-api"
import { readManifest, summariseManifest } from "./archive-info"
import { listEntries, readText } from "./zip-reader"

/** The demo's and `npm run mock`'s export must be a file the import panel can preview, like a backend export. */
describe("the mock API's .codex export", () => {
  it("is read by the archive preview", async () => {
    const api = createMockApi({ readSample: () => new TextEncoder().encode("sample") })
    const res = api.handle({ method: "POST", pathname: "/api/v1/export", search: new URLSearchParams(), body: { include_files: true, include_images: true }, session: { authed: true } })
    const archive = new Blob([res.body as Uint8Array<ArrayBuffer>], { type: "application/zip" })
    const manifest = await readManifest(archive)
    expect(manifest).toMatchObject({ format: "codex-library", version: 1, scope: "all", counts: { books: api.books.length } })
    expect(summariseManifest(manifest!, archive.size).headline).toMatch(new RegExp(`^${api.books.length} books`))
    const entries = (await listEntries(archive)) ?? []
    const books = await readText(archive, entries.find((e) => e.name === "books.jsonl")!)
    expect(books?.trimEnd().split("\n")).toHaveLength(api.books.length)
  })
})
