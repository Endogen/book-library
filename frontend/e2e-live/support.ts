import { expect, request, type APIRequestContext, type Browser, type BrowserContext, type Page } from "@playwright/test"
import { LIVE } from "./ports"

export { expect, LIVE }

/** Server HTML is visible before React attaches; wait for the flag set by <Providers>. */
export const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

export const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768

/** Unique per test run so reruns and the three form-factor projects never collide. */
export const stamp = () => `${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`

export interface Book {
  id: string
  title: string
  tags: string[]
}

/** A signed-in API client for one library (its own cookie jar). */
export async function apiFor(baseURL: string): Promise<APIRequestContext> {
  const api = await request.newContext({ baseURL })
  const res = await api.post("/api/v1/auth/login", { data: { password: LIVE.password } })
  expect(res.ok(), `login to ${baseURL}`).toBeTruthy()
  return api
}

export async function createBook(api: APIRequestContext, title: string, extra: Record<string, unknown> = {}): Promise<Book> {
  const res = await api.post("/api/v1/books", { data: { title, authors: ["E2E Author"], ...extra } })
  expect(res.status(), await res.text()).toBe(201)
  return (await res.json()) as Book
}

export async function countBooks(api: APIRequestContext, query = ""): Promise<number> {
  const res = await api.get(`/api/v1/books?limit=1${query}`)
  return ((await res.json()) as { total: number }).total
}

export async function titles(api: APIRequestContext, q: string): Promise<string[]> {
  const res = await api.get(`/api/v1/books?limit=200&q=${encodeURIComponent(q)}`)
  return ((await res.json()) as { items: Book[] }).items.map((b) => b.title)
}

export async function removeBooksMatching(api: APIRequestContext, q: string): Promise<void> {
  const res = await api.get(`/api/v1/books?limit=200&q=${encodeURIComponent(q)}`)
  for (const book of ((await res.json()) as { items: Book[] }).items) await api.delete(`/api/v1/books/${book.id}`)
}

/** Signs the browser in through the real login endpoint (the session cookie lands in the page's context). */
export async function signIn(page: Page): Promise<void> {
  const res = await page.request.post("/api/v1/auth/login", { data: { password: LIVE.password } })
  expect(res.ok(), "sign in").toBeTruthy()
}

/** A second browser context pointed at library B, signed in. */
export async function openLibraryB(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: LIVE.b, acceptDownloads: true })
  const page = await context.newPage()
  await signIn(page)
  return { context, page }
}
