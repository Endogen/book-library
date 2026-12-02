import type { Page } from "@playwright/test"
import { generateBooks } from "../fixtures/generate"
import { mockApi } from "./support/mock-api"
import { expect, test } from "./support/test"

/** The featured banner stays in view while the library scrolls: compact bar when scrolled, full card at the top. */
const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

async function openLibrary(page: Page, layout: "grid" | "rails") {
  await page.addInitScript((l) => {
    window.localStorage.setItem("codex.library.banner", "on")
    window.localStorage.setItem("codex.library.layout", l)
  }, layout)
  await mockApi(page, { books: generateBooks(64) })
  await page.goto("/?view=library")
  await hydrated(page)
  await expect(page.getByRole("region", { name: "Featured book" })).toBeVisible()
  await expect(page.locator("[data-poster]").first()).toBeVisible()
}

const box = (page: Page) =>
  page.getByRole("region", { name: "Featured book" }).evaluate((el) => {
    const r = el.getBoundingClientRect()
    const header = document.querySelector("header.sticky")!.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, height: r.height, headerBottom: header.bottom, vh: innerHeight }
  })

for (const layout of ["grid", "rails"] as const) {
  test.describe(`featured banner, ${layout}`, () => {
    test("sticks under the top bar as a compact bar while scrolled, and expands again at the top", async ({ page }) => {
      await openLibrary(page, layout)
      const atTop = await box(page)
      expect(atTop.height, "full banner at the top").toBeGreaterThan(120)

      await page.evaluate(() => window.scrollTo(0, 1500))
      await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(900)
      await expect
        .poll(async () => (await box(page)).height, { message: "banner collapses to a compact bar", timeout: 5000 })
        .toBeLessThanOrEqual(80)
      const scrolled = await box(page)
      expect(Math.abs(scrolled.top - scrolled.headerBottom), "pinned right under the top bar").toBeLessThanOrEqual(2)
      expect(scrolled.bottom).toBeLessThan(scrolled.vh / 2)

      await page.evaluate(() => window.scrollTo(0, 0))
      await expect.poll(async () => (await box(page)).height, { message: "banner expands back", timeout: 5000 }).toBeGreaterThan(120)
    })

    test("never covers the first row of content at the top, nor the bottom navigation", async ({ page }) => {
      await openLibrary(page, layout)
      const gap = await page.evaluate(() => {
        const banner = document.querySelector('section[aria-label="Featured book"]')!.getBoundingClientRect()
        const first = document.querySelector("[data-poster], [aria-label='Featured book'] ~ * section")!.getBoundingClientRect()
        return first.top - banner.bottom
      })
      expect(gap, "space between the banner and the first row").toBeGreaterThanOrEqual(0)
      await page.evaluate(() => window.scrollTo(0, 1500))
      await expect.poll(async () => (await box(page)).height).toBeLessThanOrEqual(80)
      // phones have a bottom navigation (the desktop one is in the top bar)
      for (const nav of await page.getByRole("navigation", { name: "Primary" }).all()) {
        const nb = await nav.boundingBox()
        if (nb && nb.y > page.viewportSize()!.height / 2) expect((await box(page)).bottom).toBeLessThan(nb.y)
      }
    })

    test("still opens the featured book from the compact bar", async ({ page }) => {
      await openLibrary(page, layout)
      await page.evaluate(() => window.scrollTo(0, 1500))
      await expect.poll(async () => (await box(page)).height).toBeLessThanOrEqual(80)
      await page.locator(".cx-hero-compact").getByRole("button", { name: "Open" }).click()
      await expect(page.getByRole("dialog")).toBeVisible()
    })
  })
}
