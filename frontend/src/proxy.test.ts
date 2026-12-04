import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { MISSING_BOOK_PATH, proxy } from "./proxy"

function backendAnswers(status: number) {
  const fetchMock = vi.fn(async () => new Response("{}", { status }))
  vi.stubGlobal("fetch", fetchMock)
  return fetchMock
}

const rewrittenTo = (response: Response) => response.headers.get("x-middleware-rewrite")

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe("proxy", () => {
  it("sends a book the backend does not know to the 404 page, whichever book page was asked for", async () => {
    backendAnswers(404)
    for (const path of ["/books/nope", "/books/nope/edit", "/books/nope/read"]) {
      const response = await proxy(new NextRequest(`http://localhost${path}`))
      expect(rewrittenTo(response)).toBe(`http://localhost${MISSING_BOOK_PATH}`)
      expect(response.status).toBe(404)
    }
  })

  it("leaves the status to the prerendered 404 page in a production build", async () => {
    vi.stubEnv("NODE_ENV", "production")
    backendAnswers(404)
    const response = await proxy(new NextRequest("http://localhost/books/nope"))
    expect(rewrittenTo(response)).toBe(`http://localhost${MISSING_BOOK_PATH}`)
    expect(response.status).toBe(200)
  })

  it("lets a book that exists through to its page", async () => {
    backendAnswers(200)
    const response = await proxy(new NextRequest("http://localhost/books/b01"))
    expect(rewrittenTo(response)).toBeNull()
    expect(response.headers.get("x-middleware-next")).toBe("1")
  })

  it("lets the request through when the backend cannot say, instead of 404ing real books during an outage", async () => {
    backendAnswers(503)
    const response = await proxy(new NextRequest("http://localhost/books/b01"))
    expect(rewrittenTo(response)).toBeNull()
  })

  it("asks about the id as the backend knows it (percent-decoded, encoded once)", async () => {
    const fetchMock = backendAnswers(200)
    await proxy(new NextRequest("http://localhost/books/a%20b"))
    const [url] = fetchMock.mock.calls[0] as unknown as [string]
    expect(url).toMatch(/\/api\/v1\/books\/a%20b$/)
  })

  it("does not fall over on an id with a broken percent sequence", async () => {
    backendAnswers(404)
    const response = await proxy(new NextRequest("http://localhost/books/%E0%A4%A"))
    expect(response.status).toBe(404)
  })
})
