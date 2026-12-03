import { readFileSync } from "node:fs"
import type { Page, Route } from "@playwright/test"
import { nextFrames } from "./support/settle"
import { expect, test } from "./support/test"

/** Server HTML is visible before React attaches; wait for the flag set by <Providers> before interacting. */
const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

const exportButton = (page: Page) => page.getByRole("button", { name: /Export .* as CSV/ })

/**
 * Holds every single-book request (`GET /api/v1/books/<id>`) until `release()`. Edition is not in the list payload,
 * so exporting it fetches each book; holding those fetches keeps the export mid-flight for as long as a test needs.
 */
async function holdBookDetails(page: Page) {
  const held: Route[] = []
  await page.route(/\/api\/v1\/books\/[^/?]+$/, (route) => void held.push(route))
  return {
    held: () => held.length,
    /** Lets the held requests through and resolves once the server has answered every one of them. */
    release: async () => {
      const waiting = held.splice(0)
      await Promise.all(
        waiting.map(async (route) => {
          await route.fallback()
          await route.request().response()
        }),
      )
    },
  }
}

async function showEdition(page: Page) {
  await page.getByRole("button", { name: /^Columns/ }).click()
  await page.getByRole("checkbox", { name: "Show Edition" }).click()
  await page.keyboard.press("Escape")
}

async function openList(page: Page) {
  await page.goto("/?view=list")
  await hydrated(page)
}

test.describe("CSV export of a list that needs every book's record", () => {
  test.beforeEach(({ page }) => {
    test.skip((page.viewportSize()?.width ?? 1280) < 768, "phones get cards; the export control is the same code, covered on desktop")
  })

  test("shows progress in books, can be cancelled, and then saves no file at all", async ({ page, mock }) => {
    void mock
    const downloads: string[] = []
    page.on("download", (d) => downloads.push(d.suggestedFilename()))
    await openList(page)
    const details = await holdBookDetails(page)
    await showEdition(page)
    await exportButton(page).click()

    await expect(page.getByText(/^0 of \d+ books$/)).toBeVisible()
    await expect(page.getByRole("progressbar", { name: /export progress/i })).toHaveAttribute("aria-valuenow", "0")
    await expect(exportButton(page)).toBeDisabled()

    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page.getByText("CSV export cancelled. Nothing was saved.")).toBeVisible()
    await expect(page.getByRole("progressbar")).toHaveCount(0)
    await expect(exportButton(page)).toBeEnabled()

    await details.release()
    await expect.poll(() => details.held()).toBe(0)
    await nextFrames(page, 10) // every answer has reached the page and had its frames to (wrongly) finish the export
    await expect(exportButton(page)).toBeEnabled()
    expect(downloads).toEqual([])
  })

  test("counts up as the books arrive, then saves the file with a local date stamp and the extra column", async ({ page, mock }) => {
    void mock
    await openList(page)
    const details = await holdBookDetails(page)
    await showEdition(page)
    const download = page.waitForEvent("download")
    await exportButton(page).click()
    await expect(page.getByText(/^0 of \d+ books$/)).toBeVisible()

    await details.release()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^codex-books-\d{4}-\d{2}-\d{2}\.csv$/)
    const text = readFileSync(await file.path(), "utf8").replace(/^﻿/, "")
    expect(text.split("\r\n")[0]).toContain("Edition")
    await expect(page.getByRole("progressbar")).toHaveCount(0)
    await expect(exportButton(page)).toBeEnabled()
  })
})
