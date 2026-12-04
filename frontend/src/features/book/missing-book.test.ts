import { afterEach, describe, expect, it, vi } from "vitest"
import { isMissingBook } from "./missing-book"

function answerWith(status: number) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify({ error: { code: "book_not_found", message: "No such book." } }), { status }))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

afterEach(() => vi.unstubAllGlobals())

describe("isMissingBook", () => {
  it("asks the backend for that book, without credentials of its own", async () => {
    const fetchMock = answerWith(404)
    await isMissingBook("a b/c")
    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toMatch(/\/api\/v1\/books\/a%20b%2Fc$/)
  })

  it("is true only when the backend says the book does not exist", async () => {
    answerWith(404)
    expect(await isMissingBook("nope")).toBe(true)
  })

  it("is true for an id the backend cannot even parse (422), because no such book can exist", async () => {
    answerWith(422)
    expect(await isMissingBook("nope")).toBe(true)
  })

  it("is false for a book that exists", async () => {
    answerWith(200)
    expect(await isMissingBook("b09")).toBe(false)
  })

  it("is false when the backend fails, so an outage never turns real books into 404s", async () => {
    answerWith(500)
    expect(await isMissingBook("b09")).toBe(false)
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("fetch failed")))
    expect(await isMissingBook("b09")).toBe(false)
  })
})
