/**
 * Live-price endpoint (`POST /books/{id}/live/refresh`) and the fields it feeds (`live_*`, `price_history` on
 * `GET /books/{id}`) against a REAL backend. Skipped unless BOOKLIB_LIVE_URL is set:
 *
 *   BOOKLIB_LIVE_URL=http://127.0.0.1:8300 npm test -- live-price-live-contract
 *
 * The books are created by the test and deleted afterwards. Providers need network access and API keys, so CI runs the
 * backend through `scripts/ci_backend.py`, which swaps the built-in providers for three deterministic stubs (one that
 * answers, one that knows nothing, one that is broken); set BOOKLIB_LIVE_STUBBED=1 to also assert exactly what they say.
 * Against any other backend the checks below hold for whatever the real providers answer, including nothing.
 */
import { describe, expect, it } from "vitest"
import { bookSchema, liveRefreshSchema, type Book } from "./schemas"
import { expectStatus, liveCall, liveOwnerCookie, LIVE_BASE, type LiveResponse } from "./live-support"

const STUBBED = process.env.BOOKLIB_LIVE_STUBBED === "1"
const BARCODE = "9780306406157"

async function withBook<T>(owner: string, fields: Record<string, unknown>, run: (book: Book) => Promise<T>): Promise<T> {
  const book = bookSchema.parse(expectStatus(await liveCall("POST", "/books", { title: "Price contract probe", ...fields }, owner), 201))
  try {
    return await run(book)
  } finally {
    expect((await liveCall("DELETE", `/books/${book.id}`, undefined, owner)).status).toBe(204)
  }
}

const readBook = async (id: string): Promise<Book> => bookSchema.parse(expectStatus(await liveCall("GET", `/books/${id}`), 200))
const refresh = (id: string, owner: string): Promise<LiveResponse> => liveCall("POST", `/books/${id}/live/refresh`, undefined, owner)

describe.skipIf(!LIVE_BASE)("live price contract", () => {
  it("starts a book with no live price and no history", async () => {
    await withBook(await liveOwnerCookie(), { barcode: BARCODE }, async (created) => {
      const book = await readBook(created.id)
      expect(book).toMatchObject({ live_price: null, live_currency: null, live_availability: null, live_source: null, live_checked_at: null })
      expect(book.price_history).toEqual([])
    })
  })

  it("refuses a refresh from a visitor and for a book without a barcode, with the documented error codes", async () => {
    const owner = await liveOwnerCookie()
    await withBook(owner, {}, async (book) => {
      expect((await liveCall("POST", `/books/${book.id}/live/refresh`)).status).toBe(401)
      const res = await refresh(book.id, owner)
      expect(res.status).toBe(422)
      expect(res.body).toMatchObject({ error: { code: "no_barcode" } })
      expect((await readBook(book.id)).price_history).toEqual([])
    })
    expect((await refresh("00000000-0000-4000-8000-000000000000", owner)).body).toMatchObject({ error: { code: "book_not_found" } })
  })

  it("answers a refresh in the shape the app parses, and the book's live fields and history agree with it", async () => {
    const owner = await liveOwnerCookie()
    await withBook(owner, { barcode: BARCODE }, async (created) => {
      const res = await refresh(created.id, owner)
      if (res.status === 422) {
        expect(res.body).toMatchObject({ error: { code: "no_price_provider" } }) // nothing enabled and configured: the honest answer
        return
      }
      const outcome = liveRefreshSchema.parse(expectStatus(res, 200))
      const book = await readBook(created.id)
      expect(book.price_history).toHaveLength(outcome.answered.length)
      expect(book.price_history.map((p) => p.source).sort()).toEqual(outcome.answered.map((a) => a.provider).sort())
      if (outcome.answered.length === 0) {
        expect(outcome.live.live_price).toBeNull()
        expect(book.live_price).toBeNull()
        return
      }
      const best = outcome.answered[0]
      expect(book.live_source).toBe(best.provider)
      expect(book.live_currency).toBe(best.currency)
      expect(book.live_availability).toBe(best.availability)
      expect(Number(book.live_price)).toBe(best.price)
      expect(outcome.live.live_source).toBe(best.provider)
    })
  })

  it.skipIf(!STUBBED)("reports exactly what the stub providers said: who answered, who had nothing, who failed", async () => {
    const owner = await liveOwnerCookie()
    await withBook(owner, { barcode: BARCODE }, async (created) => {
      const first = liveRefreshSchema.parse(expectStatus(await refresh(created.id, owner), 200))
      expect(first.answered).toEqual([{ provider: "contract-stub", price: 12.34, currency: "EUR", availability: "in_stock", url: "https://example.invalid/contract-stub" }])
      expect(first.no_data).toEqual(["contract-nodata"])
      expect(first.failed).toEqual([{ provider: "contract-broken", error: "The contract stub is broken on purpose" }])
      expect(first.live).toMatchObject({ live_currency: "EUR", live_availability: "in_stock", live_source: "contract-stub" })
      expect(Number(first.live.live_price)).toBe(12.34)

      const second = liveRefreshSchema.parse(expectStatus(await refresh(created.id, owner), 200))
      expect(second.answered).toEqual(first.answered)
      const book = await readBook(created.id)
      expect(book.price_history).toHaveLength(2) // every check is a point in the history
      expect(book.price_history.every((p) => p.source === "contract-stub" && p.currency === "EUR" && Number(p.price) === 12.34)).toBe(true)
      expect(book.price_history[0].checked_at >= book.price_history[1].checked_at).toBe(true) // newest first
      expect(book.live_checked_at).not.toBeNull()
    })
  })

  it("removes the history with the book", async () => {
    const owner = await liveOwnerCookie()
    const id = await withBook(owner, { barcode: BARCODE }, async (book) => {
      await refresh(book.id, owner)
      return book.id
    })
    expect((await liveCall("GET", `/books/${id}`)).status).toBe(404)
  })
})
