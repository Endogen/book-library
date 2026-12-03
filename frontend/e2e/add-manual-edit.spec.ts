import { expectNoHorizontalScroll, expect, test } from "./support/test"
import { coverPng, openAdd, requestsTo, tap } from "./support/add"

test.describe("add by hand", () => {
  test("fills the form, uploads a cover and saves", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openAdd(page, "/add/manual")
    await page.getByRole("textbox", { name: /^Title/ }).fill("The Pamphlet of Small Hours")
    const authors = page.getByTestId("field-authors").getByRole("combobox")
    await authors.fill("Ada Quill")
    await authors.press("Enter")
    await expect(page.getByText("Ada Quill").first()).toBeVisible()

    const png = await coverPng(page, "SMALL HOURS", "Ada Quill")
    await page.getByTestId("cover-file-input").setInputFiles({ name: "small-hours.png", mimeType: "image/png", buffer: png })
    await expect(page.getByTestId("cover-status")).toContainText("small-hours.png will be uploaded")

    await tap(page.getByRole("button", { name: "Add to library" }))
    await expect(page.getByTestId("done-step")).toBeVisible({ timeout: 20_000 })
    expect(requestsTo(mock.requests, "POST /api/v1/images")).toHaveLength(1)
    expect(requestsTo(mock.requests, "POST /api/v1/books")).toHaveLength(1)
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("shows the server's validation error under the field", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/manual")
    await page.getByRole("textbox", { name: /^Title/ }).fill("A Book With a Bad Code")
    // A 13-digit code that passes the client-side shape check but fails the server's checksum rule.
    await page.getByRole("textbox", { name: /^ISBN/ }).fill("9781526613630")
    await tap(page.getByRole("button", { name: "Add to library" }))
    await expect(page.getByText(/not a valid ISBN|check digit|checksum/i).first()).toBeVisible()
    await expect(page.getByTestId("done-step")).toHaveCount(0)
  })

  test("a draft survives a reload and can be restored", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/manual")
    await page.getByRole("textbox", { name: /^Title/ }).fill("Half Written")
    // The form autosaves on a debounce: reload only once the draft is in storage.
    await expect.poll(() => page.evaluate(() => window.localStorage.getItem("codex.draft.manual"))).toContain("Half Written")
    await page.reload()
    await expect(page.getByText(/unsaved draft of "Half Written"/)).toBeVisible()
    await page.getByRole("button", { name: "Restore draft" }).click()
    await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Half Written")
  })
})

test.describe("edit and delete", () => {
  test("changes one field and sends only that field", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b01/edit")
    await expect(page.getByRole("heading", { name: "Dune", level: 1 })).toBeVisible()
    const save = page.getByRole("button", { name: "Save changes" })
    await expect(save).toBeDisabled()
    await page.getByRole("textbox", { name: /^Title/ }).fill("Dune (revised)")
    await expect(save).toBeEnabled()
    const patch = page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes("/books/b01"))
    await tap(save)
    expect((await patch).postDataJSON()).toEqual({ title: "Dune (revised)" })
    await expect(page).toHaveURL(/\/books\/b01$/)
    expect(problems).toEqual([])
  })

  test("edits the size in centimetres or inches and sends millimetres", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b01/edit")
    await page.locator('[data-section="dimensions"]').getByRole("button", { name: /Dimensions/ }).click()
    await page.getByRole("radio", { name: "cm" }).click()
    const height = page.getByRole("textbox", { name: /^Height/ })
    await expect(height).toHaveValue("21")
    await height.fill("22,5")
    await page.getByRole("radio", { name: "in" }).click()
    await expect(height).toHaveValue("8.86")
    const patch = page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes("/books/b01"))
    await tap(page.getByRole("button", { name: "Save changes" }))
    expect((await patch).postDataJSON()).toEqual({ dimensions: { height_mm: 225, width_mm: 135, thickness_mm: 38 } })
  })

  test("warns before leaving with unsaved changes", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b01/edit")
    await page.getByRole("textbox", { name: /^Title/ }).fill("Dune, unsaved")
    await page.getByRole("link", { name: /Back to the book/ }).click()
    await expect(page.getByRole("alertdialog")).toContainText("Leave without saving?")
    await page.getByRole("button", { name: "Keep editing" }).click()
    await expect(page).toHaveURL(/\/edit$/)
  })

  test("deletes a book after confirming", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b02/edit")
    await tap(page.getByRole("button", { name: "Delete this book" }))
    await expect(page.getByRole("alertdialog")).toContainText(/gone from your collection/)
    await page.getByRole("button", { name: "Delete forever" }).click()
    await expect(page).toHaveURL(/\/$/)
    expect(requestsTo(mock.requests, "DELETE /api/v1/books/b02")).toHaveLength(1)
  })

  test("replaces the cover from the edit page", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b01/edit")
    const png = await coverPng(page, "DUNE", "Frank Herbert")
    await page.getByTestId("cover-file-input").setInputFiles({ name: "dune.png", mimeType: "image/png", buffer: png })
    await tap(page.getByRole("button", { name: "Save changes" }))
    await expect(page).toHaveURL(/\/books\/b01$/)
    expect(requestsTo(mock.requests, "POST /api/v1/books/b01/cover")).toHaveLength(1)
  })
})
