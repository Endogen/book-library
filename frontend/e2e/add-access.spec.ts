import { expect, test } from "./support/test"
import { hydrated } from "./support/add"

const isPhone = (width: number | undefined) => (width ?? 1280) < 768

test.describe("owner-only access", () => {
  for (const path of ["/add", "/add/barcode", "/add/photo", "/add/manual", "/books/b01/edit"]) {
    test(`${path} sends visitors to the login page and back again`, async ({ page, mock }) => {
      void mock
      await page.goto(path)
      await expect(page).toHaveURL((url) => url.pathname === "/login" && url.searchParams.get("next") === path)
      await hydrated(page)
      await page.getByLabel("Password", { exact: true }).fill("codex")
      await page.getByRole("button", { name: "Unlock" }).click()
      await expect(page).toHaveURL((url) => url.pathname === path)
    })
  }
})

test.describe("mobile add sheet", () => {
  test("the + button opens the sheet with the three ways in, and hides on the wizard pages", async ({ page, mock }) => {
    test.skip(isPhone(page.viewportSize()?.width) === false, "the + button exists below 768px only")
    mock.session.authed = true
    await page.goto("/")
    await hydrated(page)
    await page.getByRole("button", { name: "Add a book" }).click()
    const sheet = page.getByRole("dialog")
    for (const label of ["Scan a barcode", "Photograph the cover", "Enter by hand"]) await expect(sheet.getByRole("button", { name: new RegExp(label) })).toBeVisible()
    await sheet.getByRole("button", { name: /Scan a barcode/ }).click()
    await expect(page).toHaveURL(/\/add\/barcode/)
    await hydrated(page)
    await expect(page.getByRole("button", { name: "Add a book" })).toHaveCount(0)
  })
})
