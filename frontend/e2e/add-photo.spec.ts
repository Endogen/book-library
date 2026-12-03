import { expectNoHorizontalScroll, expect, test } from "./support/test"
import { coverPng, openAdd, requestsTo, tap } from "./support/add"

test.describe("add by cover photo (real OCR in a worker, mock providers)", () => {
  test.setTimeout(120_000)

  test("reads a generated cover, finds the book and saves it with the photo as cover", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openAdd(page, "/add/photo")
    await expect(page.getByRole("heading", { name: "Photograph the cover" })).toBeVisible()

    const png = await coverPng(page, "PIRANESI", "Susanna Clarke")
    await page.getByTestId("photo-upload-input").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png })

    // Read: the engine guesses the biggest type as the title and the name as the author.
    await expect(page).toHaveURL(/step=read/)
    await expect(page.getByTestId("photo-preview")).toBeVisible()
    await expect(page.getByTestId("read-title")).toHaveValue(/piranesi/i, { timeout: 90_000 })
    await expect(page.getByTestId("read-author")).toHaveValue(/susanna clarke/i)
    await expect(page.getByTestId("ocr-line").first()).toBeVisible()

    // Tap-assign: taking a line out of the author field and putting it back.
    const author = page.getByTestId("read-author")
    await page.getByRole("button", { name: /Remove from author: Susanna Clarke/ }).click()
    await expect(author).toHaveValue("")
    await page.getByRole("button", { name: /Use as author: Susanna Clarke/ }).click()
    await expect(author).toHaveValue("Susanna Clarke")

    await tap(page.getByRole("button", { name: /Find this book/ }))
    await expect(page).toHaveURL(/step=match/)
    const cards = page.getByTestId("match-card")
    await expect(cards.first()).toContainText("Piranesi")
    await expect(cards.first()).toContainText(/Strong match/)

    await tap(cards.first())
    await expect(page).toHaveURL(/step=review/)
    await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Piranesi")

    // Two covers on offer: the provider's and the photo. Pick the photo.
    await tap(page.getByTestId("cover-choices").getByRole("button", { name: /Your photo/ }))
    await expect(page.getByTestId("cover-status")).toContainText("cover.png will be uploaded")
    await tap(page.getByRole("button", { name: "Add to library" }))
    await expect(page.getByTestId("done-step")).toBeVisible({ timeout: 20_000 })
    expect(requestsTo(mock.requests, "POST /api/v1/images")).toHaveLength(1)
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("'none of these' continues by hand with the read title and the photo", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/photo")
    const png = await coverPng(page, "ZXQWV", "Nobody Known")
    await page.getByTestId("photo-upload-input").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png })
    await expect(page.getByTestId("read-title")).not.toHaveValue("", { timeout: 90_000 })
    await page.getByTestId("read-title").fill("An Unlisted Pamphlet")
    await tap(page.getByRole("button", { name: /Find this book/ }))
    await expect(page.getByText(/Nothing matched/)).toBeVisible()
    await tap(page.getByTestId("none-of-these"))
    await expect(page).toHaveURL(/step=review/)
    await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("An Unlisted Pamphlet")
    await expect(page.getByTestId("cover-status")).toContainText("cover.png will be uploaded")
  })

  test("a reload on the review step keeps the form filled from the address (the photo is only an extra there)", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/photo?step=review&title=Piranesi&author=Susanna%20Clarke")
    await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Piranesi")
    await page.reload()
    await expect(page).toHaveURL(/step=review/)
    await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Piranesi")
  })

  test("refuses a file that is not a picture", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/photo")
    await page.getByTestId("photo-upload-input").setInputFiles({ name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") })
    await expect(page.getByText(/is not a picture/)).toBeVisible()
    await expect(page).not.toHaveURL(/step=read/)
  })
})
