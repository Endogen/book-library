import type { Page } from "@playwright/test"
import { bigLibraryURL } from "./support/big-library"
import { animationsIdle } from "./support/settle"
import { expect, test } from "./support/test"

/** The featured banner stays in view, at the same size, while the library scrolls. It informs; it has no buttons. */
test.use({ baseURL: bigLibraryURL() })

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

async function openLibrary(page: Page, layout: "grid" | "rails") {
  await page.addInitScript((l) => {
    window.localStorage.setItem("codex.library.banner", "on")
    window.localStorage.setItem("codex.library.layout", l)
  }, layout)
  await page.goto("/?view=library")
  await hydrated(page)
  await expect(page.getByRole("region", { name: "Featured book" })).toBeVisible()
  await expect(page.locator("[data-poster]").first()).toBeVisible()
}

/** Scrolls well down the page and waits until the scroll has landed and the banner's pinning has had its effect. */
async function scrollDown(page: Page) {
  await page.evaluate(() => window.scrollTo(0, 1500))
  await expect.poll(() => page.evaluate(() => Math.round(window.scrollY))).toBeGreaterThan(900)
  await animationsIdle(page)
}

const box = (page: Page) =>
  page.getByRole("region", { name: "Featured book" }).evaluate((el) => {
    const r = el.getBoundingClientRect()
    const header = document.querySelector("header.sticky")!.getBoundingClientRect()
    return { top: r.top, bottom: r.bottom, height: r.height, headerBottom: header.bottom, vh: innerHeight }
  })

for (const layout of ["grid", "rails"] as const) {
  test.describe(`featured banner, ${layout}`, () => {
    test("stays pinned under the top bar at the same size while scrolling", async ({ page }) => {
      await openLibrary(page, layout)
      const atTop = await box(page)
      expect(atTop.height, "full banner at the top").toBeGreaterThan(120)

      await scrollDown(page)
      const scrolled = await box(page)
      expect(Math.abs(scrolled.top - scrolled.headerBottom), "pinned right under the top bar").toBeLessThanOrEqual(2)
      expect(scrolled.height, "same height as at the top").toBeCloseTo(atTop.height, 0)

      await page.evaluate(() => window.scrollTo(0, 0))
      await expect.poll(async () => (await box(page)).height, "back to the full banner at the top").toBeCloseTo(atTop.height, 0)
    })

    test("never covers the first row of content at the top", async ({ page }) => {
      await openLibrary(page, layout)
      const gap = await page.evaluate(() => {
        const banner = document.querySelector('section[aria-label="Featured book"]')!.getBoundingClientRect()
        const first = document.querySelector("[data-poster], [aria-label='Featured book'] ~ * section")!.getBoundingClientRect()
        return first.top - banner.bottom
      })
      expect(gap, "space between the banner and the first row").toBeGreaterThanOrEqual(0)
    })

    test("has no Open button, pinned or not: clicking a poster is what opens a book", async ({ page }) => {
      await openLibrary(page, layout)
      const banner = page.getByRole("region", { name: "Featured book" })
      await expect(banner.getByRole("button")).toHaveCount(0)
      await scrollDown(page)
      await expect(banner.getByRole("button")).toHaveCount(0)
    })

    test("shows the book's details, and keeps all of them inside the fixed banner", async ({ page }) => {
      await openLibrary(page, layout)
      const banner = page.getByRole("region", { name: "Featured book" })
      const wide = (page.viewportSize()?.width ?? 0) >= 1024
      // Wide screens get the ledger, narrower ones a single meta line; hover posters until some book has facts to show.
      const facts = banner.getByTestId(wide ? "hero-ledger" : "hero-meta")
      await expect
        .poll(
          async () => {
            for (let i = 0; i < 12; i++) {
              await page.locator("[data-poster]").nth(i).hover()
              if (await facts.waitFor({ state: "visible", timeout: 500 }).then(() => true, () => false)) return true
            }
            return false
          },
          { timeout: 30_000 },
        )
        .toBe(true)
      const wrong = await page.evaluate(() => {
        const root = document.querySelector('section[aria-label="Featured book"]')!
        const frame = root.getBoundingClientRect()
        const bad: string[] = []
        for (const el of root.querySelectorAll<HTMLElement>("h2, dl, dd, ul, p")) {
          const r = el.getBoundingClientRect()
          if (r.width === 0) continue
          if (r.bottom > frame.bottom + 1 || r.right > frame.right + 1) bad.push(`${el.tagName}:${el.textContent?.slice(0, 30)}`)
        }
        return bad
      })
      expect(wrong, "everything fits inside the banner").toEqual([])
      await expect(banner.getByRole("button")).toHaveCount(0)
    })

    test("tells a sentence about the book under the pointer (for books that have a description)", async ({ page }) => {
      await openLibrary(page, layout)
      const blurb = page.getByRole("region", { name: "Featured book" }).getByTestId("hero-blurb")
      // Only some of the demo books carry a description: sweep the first posters until the banner shows one.
      await expect
        .poll(
          async () => {
            for (let i = 0; i < 12; i++) {
              await page.locator("[data-poster]").nth(i).hover()
              if (await blurb.waitFor({ state: "visible", timeout: 700 }).then(() => true, () => false)) return (await blurb.innerText()).length
            }
            return 0
          },
          { timeout: 30_000 },
        )
        .toBeGreaterThan(10)
      expect((await blurb.innerText()).length, "one short sentence").toBeLessThanOrEqual(201)
    })
  })
}
