/**
 * Parity of the mock analytics engine with the REAL one (skipped unless BOOKLIB_LIVE_URL is set):
 *
 *   BOOKLIB_LIVE_URL=http://127.0.0.1:8330 BOOKLIB_LIVE_PASSWORD=... npm test -- engine-live-contract
 *
 * The mock (`engine.ts`, `grouping.ts`, `semantic.ts`, `filters.ts`, `validation.ts`) re-implements
 * `backend/.../services/analytics` so the UI runs without Postgres. This test seeds a throwaway set of books through
 * the API (`parity-books.ts`), all carrying one unique tag, and runs the same queries through both engines. Every
 * query is AND-ed with that tag, so the rest of the library does not matter. It compares columns, rows, drill filters,
 * totals, comparison and meta; the books each drill filter selects; and the 422 answers. The books are deleted
 * afterwards. A backend change in analytics semantics fails here until the mock follows.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { bookSchema, type Book } from "../../src/lib/api/schemas"
import type { FilterGroup } from "../../src/lib/api/schemas/analytics"
import { LIVE_BASE, liveCall, liveOwnerCookie } from "../../src/lib/api/live-support"
import { createMockApi } from "../mock-api"
import { catalog, filterBooks, runQuery } from "./engine"
import { diffResults, normalise } from "./parity-compare"
import { corpus, DRILL_QUERIES, ERROR_QUERIES, type CorpusQuery } from "./parity-corpus"
import { PARITY_BOOKS } from "./parity-books"

interface ErrorBody {
  error: { code: string; message: string; details: { errors: { loc: unknown[] }[] } }
}

describe.skipIf(!LIVE_BASE)("mock analytics engine vs the real backend", () => {
  const tag = `parity-${Date.now().toString(36)}`
  const now = new Date()
  let cookie = ""
  const books: Book[] = []

  beforeAll(async () => {
    cookie = await liveOwnerCookie()
    for (const input of PARITY_BOOKS) {
      const res = await liveCall("POST", "/books", { ...input, tags: [...(input.tags ?? []), tag] }, cookie)
      if (res.status !== 201) throw new Error(`seeding failed: ${res.status} ${JSON.stringify(res.body)}`)
      books.push(bookSchema.parse((await liveCall("GET", `/books/${(res.body as { id: string }).id}`, undefined, cookie)).body))
    }
  })

  afterAll(async () => {
    await Promise.all(books.map((b) => liveCall("DELETE", `/books/${b.id}`, undefined, cookie)))
  })

  const mine: FilterGroup["children"][number] = { field: "tag", op: "eq", value: tag }
  const scope = (query: CorpusQuery): CorpusQuery => ({ ...query, filter: { op: "and", children: [mine, ...(query.filter ? [query.filter] : [])] } })

  it("serves the backend's catalog (the mock's snapshot is current)", async () => {
    const live = (await liveCall("GET", "/analytics/catalog")).body
    expect(JSON.parse(JSON.stringify(catalog()))).toEqual(JSON.parse(JSON.stringify(live)))
  })

  it.each(corpus(catalog()))("query: $name", async ({ query }) => {
    const scoped = scope(query)
    const real = await liveCall("POST", "/analytics/query", scoped, cookie)
    expect(real.status, JSON.stringify(real.body)).toBe(200)
    expect(diffResults(normalise(runQuery(books, scoped, now)), normalise(real.body))).toEqual([])
  })

  it.each(corpus(catalog()).filter((e) => DRILL_QUERIES.includes(e.name)))("drill-down: $name selects the same books", async ({ query }) => {
    const scoped = scope(query)
    const { drill } = runQuery(books, scoped, now)
    expect(drill.length).toBeGreaterThan(0)
    for (const group of drill.slice(0, 40)) {
      const filter: FilterGroup = { op: "and", children: [mine, group] }
      const real = await liveCall("POST", "/analytics/books", { filter, limit: 200 }, cookie)
      expect(real.status, JSON.stringify(real.body)).toBe(200)
      const ids = (real.body as { items: { id: string }[] }).items.map((b) => b.id).sort()
      expect(filterBooks(books, filter).map((b) => b.id).sort(), JSON.stringify(group)).toEqual(ids)
    }
  })

  const mock = createMockApi()
  const answer = (body: unknown) => mock.handle({ method: "POST", pathname: "/api/v1/analytics/query", search: new URLSearchParams(), body, session: { authed: true } })

  it.each(ERROR_QUERIES)("invalid query is refused the same way: $name", async ({ query }) => {
    const real = await liveCall("POST", "/analytics/query", query, cookie)
    const refused = answer(query)
    const [want, got] = [real.body as ErrorBody, refused.json as ErrorBody]
    expect([refused.status, got.error.code]).toEqual([real.status, want.error.code])
    if (want.error.code === "invalid_query") expect(got.error).toEqual(want.error)
    else expect(got.error.details.errors.map((e) => e.loc)).toEqual(want.error.details.errors.map((e) => e.loc))
  })
})
