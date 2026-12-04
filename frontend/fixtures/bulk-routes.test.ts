import { describe, expect, it } from "vitest"
import { bookIdsSchema, bulkDeleteResultSchema, bulkTagResultSchema } from "../src/lib/api/schemas"
import { editTagList } from "./bulk-routes.ts"
import { createMockApi, type MockRequest } from "./mock-api.ts"

function call(api: ReturnType<typeof createMockApi>, authed: boolean, method: string, path: string, query = "", body: unknown = null) {
  const req: MockRequest = { method, pathname: `/api/v1${path}`, search: new URLSearchParams(query), body, session: { authed } }
  return api.handle(req)
}

const listIds = (api: ReturnType<typeof createMockApi>, query: string) =>
  (call(api, true, "GET", "/books", `${query}&limit=200`).json as { items: { id: string }[] }).items.map((b) => b.id)

describe("the mock bulk routes behave like the backend's", () => {
  it("GET /books/ids returns every id the list returns, in the same order, with the app's schema", () => {
    const api = createMockApi()
    for (const query of ["", "tag=classic", "q=the&sort=title", "read_status=read&read_status=unread"]) {
      const body = bookIdsSchema.parse(call(api, true, "GET", "/books/ids", query).json)
      expect(body.ids).toEqual(listIds(api, query))
      expect(body.total).toBe(body.ids.length)
    }
  })

  it("refuses a visitor's owner-only filter on /books/ids like the list does", () => {
    const api = createMockApi()
    expect(call(api, false, "GET", "/books/ids", "has_file=true").status).toBe(403)
    expect(call(api, false, "GET", "/books/ids").status).toBe(200)
  })

  it("tags many books ignoring case, keeps each book's spelling, and lists unknown ids", () => {
    const api = createMockApi()
    const [first, second] = api.books
    const before = first.tags.length
    const existing = first.tags[0]
    const reply = call(api, true, "POST", "/books/bulk/tags", "", { ids: [first.id, second.id, "nope"], add: [existing?.toUpperCase() ?? "x", "brand-new"] })
    const result = bulkTagResultSchema.parse(reply.json)
    expect(result.missing).toEqual(["nope"])
    expect(result.changed + result.unchanged).toBe(2)
    expect(api.books[0].tags).toHaveLength(before + (existing ? 1 : 2))
    expect(api.books[0].tags.at(-1)).toBe("brand-new")
  })

  it("deletes many books in one call and is owner-only", () => {
    const api = createMockApi()
    const ids = api.books.slice(0, 3).map((b) => b.id)
    expect(call(api, false, "POST", "/books/bulk/delete", "", { ids }).status).toBe(401)
    const result = bulkDeleteResultSchema.parse(call(api, true, "POST", "/books/bulk/delete", "", { ids: [...ids, "nope"] }).json)
    expect(result).toEqual({ deleted: 3, missing: ["nope"] })
    expect(api.books.some((b) => ids.includes(b.id))).toBe(false)
  })

  it("applies removals before additions, ignoring case", () => {
    expect(editTagList(["Old", "keep"], ["old", "New"], ["OLD"])).toEqual(["keep", "old", "New"])
  })
})
