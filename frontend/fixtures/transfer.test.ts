import { createHash } from "node:crypto"
import { crc32 as zlibCrc32 } from "node:zlib"
import { describe, expect, it } from "vitest"
import { importResultSchema, type ImportResult } from "../src/lib/api/schemas"
import { CSV_TEMPLATE } from "./csv-import.ts"
import { createMockApi, type MockApi, type MockResponse } from "./mock-api.ts"
import { readUpload } from "./transfer.ts"
import { crc32, readZipDocs, sha256Hex } from "./zip.ts"

const session = (authed = true) => ({ authed })

function call(api: MockApi, method: string, path: string, body: unknown = null, authed = true, query = ""): MockResponse {
  return api.handle({ method, pathname: `/api/v1${path}`, search: new URLSearchParams(query), body, session: session(authed) })
}

/** A multipart body as a browser sends it, read the way every host reads it. */
async function upload(fields: Record<string, string>, file: { name: string; data: Uint8Array | string; type?: string }) {
  const boundary = "----codexmockboundary"
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  for (const [key, value] of Object.entries(fields)) parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`))
  parts.push(enc.encode(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`))
  parts.push(typeof file.data === "string" ? enc.encode(file.data) : file.data, enc.encode(`\r\n--${boundary}--\r\n`))
  const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  parts.reduce((at, p) => (bytes.set(p, at), at + p.length), 0)
  return readUpload(`multipart/form-data; boundary=${boundary}`, bytes)
}

const result = (res: MockResponse): ImportResult => importResultSchema.parse(res.json)
const errorCode = (res: MockResponse) => (res.json as { error: { code: string } }).error.code
const sample = () => new TextEncoder().encode("sample")

describe("zip helpers", () => {
  it("hash like node", () => {
    for (const text of ["", "abc", "x".repeat(1000)]) {
      const bytes = new TextEncoder().encode(text)
      expect(sha256Hex(bytes)).toBe(createHash("sha256").update(bytes).digest("hex"))
      expect(crc32(bytes)).toBe(zlibCrc32(bytes))
    }
  })
})

describe("POST /auth/change-password", () => {
  it("answers like the backend: 401, 422, 403, then 200 and the new password signs in", () => {
    const api = createMockApi({ password: "codex" })
    expect(call(api, "POST", "/auth/change-password", { current_password: "codex", new_password: "longenough" }, false).status).toBe(401)
    const short = call(api, "POST", "/auth/change-password", { current_password: "codex", new_password: "short" })
    expect(short.status).toBe(422)
    expect(errorCode(short)).toBe("validation_error")
    const wrong = call(api, "POST", "/auth/change-password", { current_password: "nope", new_password: "longenough" })
    expect([wrong.status, errorCode(wrong)]).toEqual([403, "invalid_current_password"])
    const ok = call(api, "POST", "/auth/change-password", { current_password: "codex", new_password: "longenough" })
    expect([ok.status, ok.json]).toEqual([200, { authenticated: true }])
    expect(call(api, "POST", "/auth/login", { password: "codex" }, false).status).toBe(401)
    expect(call(api, "POST", "/auth/login", { password: "longenough" }, false).status).toBe(200)
  })
})

describe("export", () => {
  it("is a real .codex: books.jsonl, the digital copies, settings and a manifest that hashes them", async () => {
    const api = createMockApi({ readSample: sample })
    expect(call(api, "POST", "/export", {}, false).status).toBe(401)
    const res = call(api, "POST", "/export", { include_files: true, include_images: true })
    expect(res.status).toBe(200)
    expect(res.headers?.["content-type"]).toBe("application/zip")
    expect(res.headers?.["content-disposition"]).toMatch(/filename="codex-export-\d{4}-\d{2}-\d{2}\.codex"/)
    const zip = (await readZipDocs(res.body as Uint8Array, () => true))!
    expect(zip.names).toEqual(expect.arrayContaining(["books.jsonl", "settings.json", "provider_settings.json"]))
    expect(zip.names.at(-1)).toBe("manifest.json")
    const manifest = JSON.parse(zip.docs["manifest.json"]) as { scope: string; counts: { books: number; files: number }; entries: Record<string, { sha256: string }> }
    expect(manifest).toMatchObject({ format: "codex-library", version: 1, scope: "all", counts: { books: api.books.length } })
    expect(manifest.entries["books.jsonl"].sha256).toBe(createHash("sha256").update(zip.docs["books.jsonl"]).digest("hex"))
    const lines = zip.docs["books.jsonl"].trimEnd().split("\n").map((l) => JSON.parse(l) as { files: { path: string }[] })
    expect(lines).toHaveLength(api.books.length)
    const paths = lines.flatMap((l) => l.files.map((f) => f.path))
    expect(paths.length).toBe(manifest.counts.files)
    for (const path of paths) expect(zip.names).toContain(path)
  })

  it("exports a selection without settings and refuses unknown ids", async () => {
    const api = createMockApi()
    const res = call(api, "POST", "/export", { ids: ["b01", "b02"], include_files: false, include_images: false })
    const zip = (await readZipDocs(res.body as Uint8Array, (name) => name === "manifest.json"))!
    expect(zip.names).not.toContain("settings.json")
    expect(JSON.parse(zip.docs["manifest.json"])).toMatchObject({ scope: "selection", counts: { books: 2, files: 0 }, include_files: false })
    const missing = call(api, "POST", "/export", { ids: ["b01", "nope"] })
    expect([missing.status, errorCode(missing)]).toEqual([404, "book_not_found"])
    expect(call(api, "GET", "/export", null, true, "ids=b01").status).toBe(200)
  })
})

describe("POST /import", () => {
  async function exported(api: MockApi) {
    return call(api, "POST", "/export", { include_files: true, include_images: true }).body as Uint8Array
  }

  it("previews a dry run, then adds the books it does not have", async () => {
    const source = createMockApi({ readSample: sample })
    const archive = await exported(source)
    const target = createMockApi({ books: source.books.slice(0, 3) })

    const dry = result(call(target, "POST", "/import", await upload({ dry_run: "true", strategy: "skip" }, { name: "lib.codex", data: archive })))
    expect(dry).toMatchObject({ dry_run: true, imported: source.books.length - 3, skipped: 3, errors: [] })
    expect(dry.items_preview?.filter((i) => i.action === "import")).toHaveLength(source.books.length - 3)
    expect(target.books).toHaveLength(3)

    const real = result(call(target, "POST", "/import", await upload({ dry_run: "false", strategy: "skip" }, { name: "lib.codex", data: archive })))
    expect(real).toMatchObject({ dry_run: false, imported: source.books.length - 3, items_preview: null })
    expect(target.books).toHaveLength(source.books.length)
    const list = call(target, "GET", "/books", null, true, "limit=200").json as { total: number }
    expect(list.total).toBe(source.books.length)

    const again = result(call(target, "POST", "/import", await upload({ strategy: "update" }, { name: "lib.codex", data: archive })))
    expect([again.imported, again.updated]).toEqual([0, 0])
  })

  it("restores settings with include_settings and strategy update", async () => {
    const source = createMockApi({ settings: { currency: "USD" } })
    const target = createMockApi()
    const res = result(call(target, "POST", "/import", await upload({ strategy: "update", include_settings: "true" }, { name: "lib.codex", data: await exported(source) })))
    expect(res.settings_imported).toMatchObject({ settings: 4, provider_settings: 5, dashboards: 0 })
    expect((call(target, "GET", "/settings").json as { currency: string }).currency).toBe("USD")
  })

  it("rejects what is not a library archive", async () => {
    const api = createMockApi()
    const res = call(api, "POST", "/import", await upload({}, { name: "lib.codex", data: "not a zip" }))
    expect([res.status, errorCode(res)]).toEqual([422, "invalid_archive"])
    expect(call(api, "POST", "/import", null).status).toBe(422)
  })
})

describe("CSV import", () => {
  it("serves the backend's template", () => {
    const res = call(createMockApi(), "GET", "/import/csv/template", null, false)
    expect(res.status).toBe(200)
    expect(res.headers?.["content-type"]).toBe("text/csv; charset=utf-8")
    expect(new TextDecoder().decode(res.body)).toBe(CSV_TEMPLATE)
    expect(CSV_TEMPLATE.split("\n")[0]).toBe("title,authors,isbn,publisher,year,pages,rating,tags,categories,read_status,date_started,date_read,language,series,series_index,binding,notes")
  })

  it("imports the filled-in template", async () => {
    const api = createMockApi()
    const before = api.books.length
    const dry = result(call(api, "POST", "/import/csv", await upload({ dry_run: "true", strategy: "skip", source: "auto" }, { name: "books.csv", data: CSV_TEMPLATE, type: "text/csv" })))
    expect(dry.items_preview).toEqual([{ line: 2, title: "The Hobbit", authors: ["J.R.R. Tolkien"], barcode: "9780261102217", action: "import" }])
    const real = result(call(api, "POST", "/import/csv", await upload({ dry_run: "false", strategy: "skip", source: "auto" }, { name: "books.csv", data: CSV_TEMPLATE })))
    expect(real.imported).toBe(1)
    expect(api.books).toHaveLength(before + 1)
    expect(api.books[0]).toMatchObject({ title: "The Hobbit", page_count: 310, rating: 4.5, tags: ["fantasy", "classic"], read_status: "read", published_date: "1937", binding: "paperback" })
  })

  it("reads a Goodreads export and reports bad rows by CSV line", async () => {
    const csv = [
      "Book Id,Title,Author,Additional Authors,ISBN,ISBN13,My Rating,Number of Pages,Year Published,Bookshelves,Exclusive Shelf",
      '1,"Dune (Dune, #1)",Frank Herbert,,"=""0441172717""","=""9780441172719""",5,612,1965,"scifi, to-read",read',
      '2,,Nobody,,,,0,,,,to-read',
    ].join("\n")
    const res = result(call(createMockApi({ books: [] }), "POST", "/import/csv", await upload({ dry_run: "true" }, { name: "goodreads.csv", data: csv })))
    expect(res.items_preview).toEqual([{ line: 2, title: "Dune", authors: ["Frank Herbert"], barcode: "9780441172719", action: "import" }])
    expect(res.errors).toEqual([{ line: 3, message: "title: Field required" }])
  })

  it("refuses a CSV without a title column", async () => {
    const res = call(createMockApi(), "POST", "/import/csv", await upload({}, { name: "x.csv", data: "foo,bar\n1,2\n" }))
    expect([res.status, errorCode(res)]).toEqual([422, "invalid_csv"])
  })
})
