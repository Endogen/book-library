import { describe, expect, it, vi } from "vitest"
import { buildZip } from "./build-zip.test-util"
import { readManifest, previewCovers, summariseManifest, type Manifest } from "./archive-info"

const manifest: Manifest = {
  format: "codex-library",
  version: 1,
  exported_at: "2026-12-02T17:18:06Z",
  generator: "codex-backend/0.1.0",
  scope: "all",
  counts: { books: 12, images: 10, files: 3 },
  include_files: true,
  include_images: true,
}

const archive = (extra: { name: string; data: Buffer; deflate?: boolean }[] = []) =>
  buildZip([{ name: "manifest.json", data: Buffer.from(JSON.stringify(manifest)), deflate: true }, ...extra])

describe("readManifest", () => {
  it("reads and validates manifest.json from a real archive", async () => {
    expect(await readManifest(archive())).toEqual(manifest)
  })

  it("tolerates a string version like '1.3' and unknown fields", async () => {
    const odd = buildZip([{ name: "manifest.json", data: Buffer.from(JSON.stringify({ ...manifest, version: "1.3", entries: {}, extra: 1 })) }])
    expect((await readManifest(odd))?.version).toBe(1)
  })

  it("returns null for archives without a usable manifest", async () => {
    expect(await readManifest(buildZip([{ name: "books.jsonl", data: Buffer.from("{}") }]))).toBeNull()
    expect(await readManifest(buildZip([{ name: "manifest.json", data: Buffer.from("nope") }]))).toBeNull()
    expect(await readManifest(new Blob(["not a zip"]))).toBeNull()
  })
})

describe("summariseManifest", () => {
  it("describes a whole-collection export", () => {
    const s = summariseManifest(manifest, 5_242_880)
    expect(s.headline).toBe("12 books, 10 covers and 3 digital copies")
    expect(s.facts).toContainEqual(["Scope", "Whole collection (with settings)"])
    expect(s.facts).toContainEqual(["Size", "5.0 MB"])
  })

  it("describes a selection without images or files", () => {
    const s = summariseManifest({ ...manifest, scope: "selection", counts: { books: 1, images: 0, files: 0 }, include_files: false, include_images: false }, 2048)
    expect(s.headline).toBe("1 book (covers and digital copies left out)")
    expect(s.facts).toContainEqual(["Scope", "Selection"])
  })
})

describe("previewCovers", () => {
  const books = [
    { title: "A", cover_image: "images/aaa" },
    { title: "B", cover_image: null },
    { title: "C", cover_image: "images/ccc" },
  ]
    .map((b) => JSON.stringify(b))
    .join("\n")

  it("maps source lines to object URLs of the cover bytes, skipping books without one", async () => {
    const created: Blob[] = []
    vi.stubGlobal("URL", { createObjectURL: (b: Blob) => (created.push(b), `blob:cover-${created.length}`), revokeObjectURL: () => undefined })
    const zip = archive([
      { name: "books.jsonl", data: Buffer.from(books), deflate: true },
      { name: "images/aaa.jpg", data: Buffer.from([1, 2, 3]) },
      { name: "images/ccc.png", data: Buffer.from([4, 5]) },
    ])
    const covers = await previewCovers(zip, [1, 2, 3], 10)
    expect([...covers.keys()]).toEqual([1, 3])
    expect(covers.get(1)).toBe("blob:cover-1")
    expect(created[0].type).toBe("image/jpeg")
    expect(created[1].type).toBe("image/png")
    vi.unstubAllGlobals()
  })

  it("returns nothing when the archive has no books.jsonl or the images were left out", async () => {
    expect((await previewCovers(archive(), [1], 5)).size).toBe(0)
  })

  it("never extracts more than the cap", async () => {
    vi.stubGlobal("URL", { createObjectURL: () => "blob:x", revokeObjectURL: () => undefined })
    const zip = archive([
      { name: "books.jsonl", data: Buffer.from(books) },
      { name: "images/aaa.jpg", data: Buffer.from([1]) },
      { name: "images/ccc.png", data: Buffer.from([2]) },
    ])
    expect((await previewCovers(zip, [1, 3], 1)).size).toBe(1)
    vi.unstubAllGlobals()
  })
})
