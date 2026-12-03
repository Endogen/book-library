import type { Page } from "@playwright/test"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
const wide = (page: Page) => (page.viewportSize()?.width ?? 0) >= 1024

test.describe("filter sidebar", () => {
  test("can be hidden and shown again, and the choice is remembered", async ({ page, mock }) => {
    test.skip(!wide(page), "the sidebar is a wide-screen layout; narrower screens use the drawer")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const sidebar = page.getByRole("complementary", { name: "Filters" })
    const books = page.getByRole("region", { name: "Books" })
    await expect(sidebar).toBeVisible()
    const narrow = (await books.boundingBox())!.width

    await page.getByRole("button", { name: "Hide filters" }).first().click()
    await expect(sidebar).toHaveCount(0)
    await expect.poll(async () => (await books.boundingBox())!.width, "the books take the room").toBeGreaterThan(narrow + 200)
    await expect(page).not.toHaveURL(/[?&](sidebar|filters)=/)

    await page.reload()
    await hydrated(page)
    await expect(sidebar).toHaveCount(0)

    await page.getByRole("button", { name: "Show filters" }).click()
    await expect(sidebar).toBeVisible()
    await page.getByRole("button", { name: "Hide filters" }).first().click() // the icon in the sidebar header
    await expect(sidebar).toHaveCount(0)
  })

  test("hidden filters still apply, and the toolbar says how many are on", async ({ page, mock }) => {
    test.skip(!wide(page), "wide screens only")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    await page.getByRole("complementary", { name: "Filters" }).getByRole("checkbox", { name: "Unread" }).click()
    await expect(page).toHaveURL(/status=unread|read_status=unread|unread/)
    await page.getByRole("button", { name: "Hide filters" }).first().click()
    const show = page.getByRole("button", { name: /Show filters/ })
    await expect(show).toContainText("1")
    await expect(page).toHaveURL(/unread/)
  })

  test("narrower screens have no toggle, only the drawer", async ({ page, mock }) => {
    test.skip(wide(page), "narrow screens only")
    void mock
    await page.goto("/")
    await hydrated(page)
    await expect(page.getByRole("button", { name: /(Hide|Show) filters/ })).toBeHidden()
    await expect(page.getByRole("button", { name: "Filters" })).toBeVisible()
  })
})
