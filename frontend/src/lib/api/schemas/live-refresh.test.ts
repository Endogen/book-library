import { describe, expect, it } from "vitest"
import { liveRefreshSchema } from "./book"

describe("liveRefreshSchema", () => {
  it("reads the backend's nested shape: the updated live block first, then who answered", () => {
    const parsed = liveRefreshSchema.parse({
      live: { live_price: 12.5, live_currency: "EUR", live_availability: "in_stock", live_source: "openlibrary", live_url: null, live_checked_at: "2026-01-01T00:00:00Z" },
      answered: [{ provider: "openlibrary", price: 12.5, currency: "EUR", availability: "in_stock", url: null }],
      no_data: ["isbndb"],
      failed: [{ provider: "amazon", error: "timeout" }],
    })
    expect(Number(parsed.live.live_price)).toBe(12.5)
    expect(parsed.answered).toHaveLength(1)
    expect(parsed.no_data).toEqual(["isbndb"])
    expect(parsed.failed[0].provider).toBe("amazon")
  })

  it("reports no price when nothing answered", () => {
    const parsed = liveRefreshSchema.parse({ live: { live_price: null }, answered: [], no_data: ["a"], failed: [] })
    expect(parsed.live.live_price).toBeNull()
  })
})
