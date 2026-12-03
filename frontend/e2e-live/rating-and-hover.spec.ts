import { test, type Locator, type Page } from "@playwright/test"
import { startSampler, stopSampler, sweep } from "../e2e/support/hover-sampler"
import { apiFor, createBook, expect, hydrated, LIVE, signIn, stamp } from "./support"

/** The star rating editor and chart hovering against a REAL backend (64 demo books). */

const slider = (page: Page) => page.getByRole("slider", { name: "Rating" }).first()

async function pointOn(s: Locator, n: number, side: number) {
  await s.scrollIntoViewIfNeeded()
  await s.page().waitForTimeout(300)
  const box = await s.locator("[data-star-slot]").nth(n - 1).boundingBox()
  if (!box) throw new Error("no star")
  return { x: box.x + box.width * side, y: box.y + box.height / 2 }
}

test.describe("star rating (real backend)", () => {
  test("5.0 is reachable from 4.5 and persists; Clear removes the rating", async ({ page }) => {
    const api = await apiFor(LIVE.a)
    const book = await createBook(api, `Rating probe ${stamp()}`, { rating: 4.5 })
    const rating = async () => ((await (await api.get(`/api/v1/books/${book.id}`)).json()) as { rating: number | null }).rating
    try {
      await signIn(page)
      await page.goto(`/books/${book.id}`)
      await hydrated(page)
      await expect(slider(page)).toHaveAttribute("aria-valuenow", "4.5")
      await expect(slider(page)).toHaveAttribute("aria-valuetext", "4.5 out of 5")
      const right = await pointOn(slider(page), 5, 0.75)
      await page.mouse.click(right.x, right.y)
      await expect.poll(rating).toBe(5)
      await expect(slider(page)).toHaveAttribute("aria-valuenow", "5")
      const left = await pointOn(slider(page), 5, 0.25)
      await page.mouse.click(left.x, left.y)
      await expect.poll(rating).toBe(4.5)
      await page.getByRole("button", { name: "Clear rating" }).first().click()
      await expect.poll(rating).toBeNull()
      await expect(slider(page)).toHaveAttribute("aria-valuetext", "Not rated")
    } finally {
      await api.delete(`/api/v1/books/${book.id}`)
      await api.dispose()
    }
  })
})

test.describe("analytics hover (real backend)", () => {
  test.setTimeout(240_000)
  test("sweeping the Authors dashboard causes no scrollbar toggles, resizes or layout shifts", async ({ page }) => {
    await page.goto("/analytics/authors")
    await hydrated(page)
    await page.locator("[data-widget]:visible [data-chart]").first().waitFor({ timeout: 30_000 })
    const widgets = page.locator("[data-widget]:visible")
    const failures: string[] = []
    let marks = 0
    for (let i = 0; i < (await widgets.count()); i++) {
      const widget = widgets.nth(i)
      const n = await widget.locator("[data-mark]").count()
      if (n === 0) continue
      marks += n
      await startSampler(page, widget)
      await sweep(page, widget)
      const report = await stopSampler(page)
      if (report.scrollbarToggles + report.sizeChanges + report.documentOverflowToggles > 0 || report.layoutShift > 0.001) failures.push(JSON.stringify(report))
    }
    expect(marks).toBeGreaterThan(0)
    expect(failures).toEqual([])
  })
})
