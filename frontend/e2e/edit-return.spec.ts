import type { Page } from "@playwright/test"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

test.describe("leaving the edit page", () => {
  test("Cancel returns to the collection view behind the popup, skipping the popup", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/?view=library&sort=title&book=b01")
    await hydrated(page)
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(/[?&]book=/)

    await dialog.getByRole("link", { name: "Edit" }).click()
    await expect(page).toHaveURL(/\/books\/[^/]+\/edit\?from=/)
    await hydrated(page)
    await expect(page.getByRole("link", { name: "Back to the collection" })).toBeVisible()

    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page).toHaveURL((url) => url.pathname === "/" && url.searchParams.get("view") === "library" && url.searchParams.get("sort") === "title")
    await expect(page).not.toHaveURL(/[?&]book=/)
    await expect(page.getByRole("dialog")).toHaveCount(0)
  })

  test("without an origin Cancel goes to the book page, and a hostile from= is ignored", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/books/b01/edit")
    await hydrated(page)
    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page).toHaveURL(/\/books\/b01$/)

    await page.goto("/books/b01/edit?from=//evil.example/x")
    await hydrated(page)
    await expect(page.getByRole("link", { name: "Back to the book" })).toBeVisible()
    await page.getByRole("button", { name: "Cancel" }).click()
    await expect(page).toHaveURL(/\/books\/b01$/)
  })
})
