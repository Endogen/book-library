import { describe, expect, it } from "vitest"
import { buildZip } from "./build-zip.test-util"
import { listEntries, readEntry, readText } from "./zip-reader"

const manifest = JSON.stringify({ format: "codex-library", version: 1 })

describe("zip reader", () => {
  it("lists entries from the central directory", async () => {
    const zip = buildZip([
      { name: "books.jsonl", data: Buffer.from('{"title":"A"}\n'), deflate: true },
      { name: "images/abc.jpg", data: Buffer.from([1, 2, 3]) },
      { name: "manifest.json", data: Buffer.from(manifest), deflate: true },
    ])
    const entries = await listEntries(zip)
    expect(entries?.map((e) => e.name)).toEqual(["books.jsonl", "images/abc.jpg", "manifest.json"])
  })

  it("reads deflated and stored entries", async () => {
    const zip = buildZip([
      { name: "manifest.json", data: Buffer.from(manifest), deflate: true },
      { name: "images/abc.jpg", data: Buffer.from([1, 2, 3]) },
    ])
    const entries = (await listEntries(zip)) ?? []
    expect(await readText(zip, entries[0])).toBe(manifest)
    const image = await readEntry(zip, entries[1])
    expect(new Uint8Array(await (image as Blob).arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it("finds the directory even behind a trailing archive comment", async () => {
    const zip = buildZip([{ name: "manifest.json", data: Buffer.from(manifest) }], "made by codex")
    expect((await listEntries(zip))?.[0].name).toBe("manifest.json")
  })

  it("returns null for something that is not a zip", async () => {
    expect(await listEntries(new Blob(["hello, not a zip at all, really not"]))).toBeNull()
    expect(await listEntries(new Blob([]))).toBeNull()
  })
})
