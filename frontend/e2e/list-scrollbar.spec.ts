import type { Page } from "@playwright/test"
import { bigLibraryURL } from "./support/big-library"
import { expect, test } from "./support/test"

/** The ledger scrolls sideways only when its columns really are wider than the screen, and then the bar is in reach. */
test.use({ baseURL: bigLibraryURL() })

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

async function openList(page: Page, width: number) {
  await page.setViewportSize({ width, height: 800 })
  await page.goto("/?view=list")
  await hydrated(page)
  await expect(page.getByRole("table", { name: "Books" })).toBeVisible()
  await expect(page.locator("[data-list-row]").first()).toBeVisible()
}

const body = (page: Page) =>
  page.evaluate(() => {
    const el = document.querySelector<HTMLElement>("[data-list-table] > [role=rowgroup]:nth-child(2)")!
    return { client: el.clientWidth, scroll: el.scrollWidth }
  })

test.describe("list sideways scroll", () => {
  test.skip(({ isMobile }) => isMobile, "phones show cards, not the table")

  for (const width of [1920, 1600, 1280]) {
    test(`${width}px: the default columns give way to fit, so there is no scrollbar at all`, async ({ page }) => {
      await openList(page, width)
      const { client, scroll } = await body(page)
      expect(scroll, "nothing to scroll sideways").toBeLessThanOrEqual(client)
      await expect(page.getByTestId("list-scrollbar")).toHaveCount(0)
      await expect(page.locator("html")).not.toHaveJSProperty("scrollWidth", width + 1)
    })
  }

  test("a narrow window keeps the columns readable and scrolls, with the bar in reach and the page itself not scrolling", async ({ page }) => {
    await openList(page, 900)
    await expect(page.getByTestId("list-scrollbar")).toBeVisible()
    const widths = await page.locator("[role=columnheader]").evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)))
    expect(Math.min(...widths.filter((w) => w > 48)), "no column is crushed").toBeGreaterThanOrEqual(72)
    await expect(page.locator("html")).not.toHaveJSProperty("scrollWidth", 901)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0)
  })

  test("columns the owner made wide get a bar pinned to the bottom of the window, which moves the heading and rows together", async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.setItem("codex.list.config", JSON.stringify({ columns: ["cover", "title", "authors", "published_date", "rating"], widths: { title: 700, authors: 500 }, density: "comfortable" }))
    })
    await openList(page, 1024)
    const bar = page.getByTestId("list-scrollbar")
    await expect(bar).toBeVisible()
    const inView = await bar.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return { bottom: r.bottom, vh: innerHeight }
    })
    expect(inView.bottom, "in reach without scrolling to the end of the list").toBeLessThanOrEqual(inView.vh + 1)
    expect(inView.bottom).toBeGreaterThan(inView.vh - 40)

    await bar.evaluate((el) => (el.scrollLeft = 200))
    await expect.poll(async () => page.evaluate(() => document.querySelector("[data-list-table] > [role=rowgroup]:nth-child(2)")!.scrollLeft)).toBeGreaterThan(150)
    await expect(page.locator("[data-list-table]")).toHaveAttribute("data-scrolled", "true")

    await page.evaluate(() => window.scrollTo(0, 1500))
    await expect(bar).toBeVisible()
    const after = await bar.evaluate((el) => el.getBoundingClientRect().bottom)
    expect(after, "still at the bottom of the window further down").toBeGreaterThan(inView.vh - 40)
  })
})
