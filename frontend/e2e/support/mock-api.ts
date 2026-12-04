import type { Page, Route } from "@playwright/test"
import { createMockApi, type MockApi, type MockApiOptions } from "../../fixtures/mock-api"
import { readSampleFile } from "../../fixtures/node-samples"
import { readUpload } from "../../fixtures/transfer"

export interface InstalledMock {
  api: MockApi
  /** Flip the signed-in state from a test (`mock.session.authed = true`). */
  session: { authed: boolean }
  /** Every `/api/v1` request the page made, in order ("GET /api/v1/books?...") */
  requests: string[]
}

/**
 * Mocks the whole `/api/v1/*` surface for one page from the shared fixtures
 * (same implementation as `npm run mock`). Call before `page.goto`.
 *
 *   const mock = await mockApi(page, { authed: true })
 *   await page.goto("/")
 */
export async function mockApi(page: Page, options: MockApiOptions & { authed?: boolean } = {}): Promise<InstalledMock> {
  const api = createMockApi({ readSample: readSampleFile, ...options })
  const session = { authed: options.authed ?? false }
  const requests: string[] = []

  const handle = async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    requests.push(`${request.method()} ${url.pathname}${url.search}`)
    const body = request.postDataBuffer()
    const contentType = request.headers()["content-type"] ?? ""
    const isJson = contentType.includes("json")
    const res = api.handle({
      method: request.method(),
      pathname: url.pathname,
      search: url.searchParams,
      body: isJson && body ? JSON.parse(body.toString("utf8")) : await readUpload(contentType, body),
      session,
    })
    if (res.delayMs) await new Promise((r) => setTimeout(r, res.delayMs))
    await route.fulfill({
      status: res.status,
      headers: res.headers,
      ...(res.json !== undefined ? { json: res.json } : { body: res.body ? Buffer.from(res.body) : undefined }),
    })
  }

  await page.route("**/api/v1/**", handle)
  return { api, session, requests }
}
