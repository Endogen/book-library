import { MOCK_CODES } from "../fixtures/lookup"
import { expectNoHorizontalScroll, expect, test } from "./support/test"
import { lookUp, openAdd, requestsTo, tap, typeBarcode } from "./support/add"

test.describe("add by barcode (typed ISBN, mock providers)", () => {
  test("finds a book, compares providers, cherry-picks a field and saves", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openAdd(page, "/add/barcode")
    await lookUp(page, MOCK_CODES.everywhere)

    // Result step: the default provider answered first and the URL carries the step.
    await expect(page).toHaveURL(/step=result&code=/)
    await expect(page.getByRole("heading", { name: "Is this your book?" })).toBeFocused()
    await expect(page.getByTestId("preview-title")).toHaveText("Piranesi")
    await expect(page.getByText("Bloomsbury Publishing").first()).toBeVisible()

    // Ask every provider: failed ones are shown calmly, differing fields are marked.
    await page.getByRole("button", { name: "Compare all providers" }).click()
    await expect(page.getByRole("list", { name: "Providers" }).locator('[data-provider="hardcover"]')).toHaveAttribute("data-state", "fail")
    await expect(page.getByText(/Hardcover could not answer/)).toBeVisible()
    await expect(page.locator('[data-field="publisher"]')).toHaveAttribute("data-differs", "true")

    // Cherry-pick Google Books' publisher; the title keeps the default provider.
    const publisher = page.getByRole("radiogroup", { name: "Publisher: choose a source" })
    await tap(publisher.getByRole("radio").filter({ hasText: "Google Books" }).first())
    await expect(page.getByTestId("preview-title").locator("xpath=ancestor::div[1]")).toContainText("Bloomsbury")

    await tap(page.getByRole("button", { name: /Review and save/ }))
    await expect(page).toHaveURL(/step=review/)
    await expect(page.getByRole("textbox", { name: /^Title/ })).toHaveValue("Piranesi")
    await expect(page.getByLabel("ISBN / barcode")).toHaveValue(MOCK_CODES.everywhere)
    await expect(page.getByRole("textbox", { name: /^Publisher/ })).toHaveValue("Bloomsbury")

    await tap(page.getByRole("button", { name: "Add to library" }))
    await expect(page.getByTestId("done-step")).toBeVisible()
    await expect(page.getByRole("heading", { name: "Added to your library" })).toBeVisible()
    await expect(page.getByRole("button", { name: /Scan the next one/ })).toBeVisible()
    await expect(page.getByRole("link", { name: "Open book" })).toBeVisible()
    expect(requestsTo(mock.requests, "POST /api/v1/lookup/candidate/import")).toHaveLength(1)
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("warns about a duplicate and needs an explicit 'add anyway'", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/barcode")
    await lookUp(page, MOCK_CODES.duplicate)

    await expect(page.getByTestId("duplicate-warning")).toContainText("You already own this book")
    const continueButton = page.getByRole("button", { name: /Review and save/ })
    await expect(continueButton).toBeDisabled()
    await tap(page.getByLabel("Add another copy anyway"))
    await expect(continueButton).toBeEnabled()
    await tap(continueButton)

    // A second copy is saved without the (unique) barcode.
    await expect(page.getByLabel("ISBN / barcode")).toHaveValue("")
    await tap(page.getByRole("button", { name: "Add to library" }))
    await expect(page.getByTestId("done-step")).toBeVisible()
  })

  test("rejects a bad checksum while typing and shows a calm miss for an unknown code", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/barcode")
    await typeBarcode(page, "9781526613630")
    await expect(page.getByRole("status").filter({ hasText: /check digit|checksum/i })).toBeVisible()
    await expect(page.getByRole("button", { name: "Look it up" })).toBeDisabled()

    await page.getByLabel("ISBN or barcode number").fill(MOCK_CODES.unknown)
    await page.getByRole("button", { name: "Look it up" }).click()
    await expect(page.getByText(/No provider knows/)).toBeVisible()
    await expect(page.getByRole("button", { name: /Continue by hand/ })).toBeVisible()
  })

  test("does not claim a book is unknown when providers failed to answer, and offers another try", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openAdd(page, "/add/barcode")
    await lookUp(page, MOCK_CODES.unreachable)
    const miss = page.getByTestId("no-match")
    await expect(miss).toContainText(/No answer yet/)
    await expect(miss).not.toContainText(/No provider knows/)
    await expect(page.getByText(/rate limit or quota is exhausted/).first()).toBeVisible()
    await expect(miss.getByRole("button", { name: "Try again" })).toBeVisible()
    await expect(miss.getByRole("button", { name: /Continue by hand/ })).toBeVisible()
    expect(problems).toEqual([])
  })

  test("batch mode queues several codes, then saves the pile", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openAdd(page, "/add/barcode")
    await page.getByRole("tab", { name: "Type or paste" }).click()
    await page.getByRole("switch", { name: "Batch mode" }).click()
    // The mode lives in the URL: wait for it to settle before typing.
    await expect(page).toHaveURL(/mode=batch/)
    await expect(page.getByRole("switch", { name: "Batch mode" })).toBeChecked()
    for (const code of [MOCK_CODES.batchA, MOCK_CODES.batchB]) {
      await page.getByLabel("ISBN or barcode number").fill(code)
      await page.getByRole("button", { name: "Look it up" }).click()
    }
    const tray = page.getByTestId("batch-tray")
    await expect(tray.getByTestId("batch-item")).toHaveCount(2)
    await expect(tray.locator('[data-status="found"]')).toHaveCount(2, { timeout: 15_000 })

    await tap(tray.getByRole("button", { name: /Review and save/ }))
    await expect(page.getByTestId("batch-review")).toBeVisible()
    await tap(page.getByRole("button", { name: /^Save 2 books/ }))
    await expect(page.getByTestId("batch-review").locator('[data-status="saved"]')).toHaveCount(2, { timeout: 15_000 })
    expect(requestsTo(mock.requests, "POST /api/v1/lookup/candidate/import")).toHaveLength(2)
    expect(problems).toEqual([])
  })

  test("without a working camera the scanner explains and offers other ways in", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/add/barcode")
    await page.getByRole("tab", { name: "Camera" }).click()
    const scanner = page.getByTestId("scanner")
    await expect(scanner).toHaveAttribute("data-status", "error")
    await expect(scanner.getByRole("alert")).toContainText(/camera/i)
    await expect(scanner.getByRole("button", { name: "Type the ISBN" })).toBeVisible()
  })
})
