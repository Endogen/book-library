import type { Page } from "@playwright/test"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
const cancel = (page: Page) => page.getByRole("button", { name: "Cancel" }).click()

test.describe("leaving the edit page returns to wherever it was opened", () => {
  test.beforeEach(({ mock }) => {
    mock.session.authed = true
  })

  test("opened from the popup over a list: Cancel is that same list with the popup, and it can be repeated", async ({ page }) => {
    await page.goto("/?view=list&sort=title&book=b01")
    await hydrated(page)
    await page.getByRole("dialog").getByRole("link", { name: "Edit" }).click()
    await expect(page).toHaveURL(/\/books\/b01\/edit\?from=/)
    await hydrated(page)

    await cancel(page)
    await expect(page).toHaveURL((url) => url.pathname === "/" && url.searchParams.get("view") === "list" && url.searchParams.get("book") === "b01")
    await expect(page.getByRole("dialog")).toBeVisible()
    await expect(page.getByRole("form")).toHaveCount(0)

    // Close the popup, open the editor again, Cancel again: still works.
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await expect(page).not.toHaveURL(/[?&]book=/)
    await page.goto("/?view=list&sort=title&book=b01")
    await hydrated(page)
    await page.getByRole("dialog").getByRole("link", { name: "Edit" }).click()
    await hydrated(page)
    await cancel(page)
    await expect(page).toHaveURL(/[?&]book=b01/)
  })

  test("opened from the book's detail page: Cancel is the detail page, not a popup over the form", async ({ page }) => {
    await page.goto("/books/b01")
    await hydrated(page)
    await page.getByRole("link", { name: "Edit" }).first().click()
    await expect(page).toHaveURL(/\/books\/b01\/edit\?from=%2Fbooks%2Fb01/)
    await hydrated(page)

    await cancel(page)
    await expect(page).toHaveURL(/\/books\/b01$/)
    await expect(page.getByRole("dialog")).toHaveCount(0)
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()

    // And again from the same page.
    await page.getByRole("link", { name: "Edit" }).first().click()
    await hydrated(page)
    await cancel(page)
    await expect(page).toHaveURL(/\/books\/b01$/)
    await expect(page.getByRole("dialog")).toHaveCount(0)
  })

  test("without an origin Cancel goes to the book page, and a hostile from= is ignored", async ({ page }) => {
    await page.goto("/books/b01/edit")
    await hydrated(page)
    await cancel(page)
    await expect(page).toHaveURL(/\/books\/b01$/)
    await expect(page.getByRole("dialog")).toHaveCount(0)

    await page.goto("/books/b01/edit?from=//evil.example/x")
    await hydrated(page)
    await expect(page.getByRole("link", { name: "Back to the book" })).toBeVisible()
    await cancel(page)
    await expect(page).toHaveURL(/\/books\/b01$/)
  })

  test("Cancel keeps working after the page is reloaded", async ({ page }) => {
    await page.goto("/?view=library&book=b01")
    await hydrated(page)
    await page.getByRole("dialog").getByRole("link", { name: "Edit" }).click()
    await hydrated(page)
    await page.reload()
    await hydrated(page)
    await cancel(page)
    await expect(page).toHaveURL(/[?&]book=b01/)
    await expect(page.getByRole("dialog")).toBeVisible()
  })
})
