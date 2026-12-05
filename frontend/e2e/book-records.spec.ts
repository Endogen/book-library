import type { Locator, Page } from "@playwright/test"
import { expect, expectNoHorizontalScroll, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
const section = (page: Page, id: string) => page.locator(`section[data-section="${id}"]`)

/** On phones every section but the first ones is folded behind its heading: unfold it. */
async function openSection(page: Page, id: string): Promise<Locator> {
  const frame = section(page, id)
  await expect(frame).toBeVisible()
  const toggle = frame.locator("h2 button[aria-expanded]")
  if ((await toggle.count()) > 0 && (await toggle.getAttribute("aria-expanded")) === "false") await toggle.click()
  return frame
}

async function ownerOn(page: Page, mock: { session: { authed: boolean } }, path: string) {
  mock.session.authed = true
  await page.goto(path)
  await hydrated(page)
}

test.describe("reading log", () => {
  test("logs a past read, reads it again, moves the bookmark and finishes", async ({ page, mock, problems }) => {
    await ownerOn(page, mock, "/books/b05")
    const reading = await openSection(page, "reading")
    await expect(reading.getByText(/No reads logged yet/)).toBeVisible()

    await reading.getByRole("button", { name: "Log a past read" }).click()
    const dialog = page.getByRole("dialog", { name: "Log a read" })
    await dialog.getByLabel("Started", { exact: true }).fill("2019-01-05")
    await dialog.getByLabel("Finished", { exact: true }).fill("2019-02-10")
    await dialog.getByLabel("Note").fill("A winter in the mountains.")
    await dialog.getByRole("button", { name: "Log read" }).click()
    await expect(dialog).toBeHidden()
    const log = reading.getByRole("list", { name: "Reading log" })
    await expect(log.getByRole("listitem")).toHaveCount(1)
    await expect(log).toContainText("Jan 5 – Feb 10, 2019")
    await expect(log).toContainText("A winter in the mountains.")

    await reading.getByRole("button", { name: "Read again" }).click()
    const now = reading.locator("[data-now-reading]")
    await expect(now).toBeVisible()
    await now.getByRole("spinbutton", { name: "I am on page" }).fill("76")
    await now.getByRole("button", { name: "Update" }).click()
    await expect(now.getByRole("progressbar", { name: "Reading progress" })).toHaveAttribute("aria-valuenow", "25") // 76 of 304
    await expect(page.locator("header [data-slot=badge]", { hasText: /^Reading$/ })).toBeVisible() // the hero's status label follows

    await now.getByRole("button", { name: "Finished" }).click()
    await expect(now).toBeHidden()
    await expect(log.getByRole("listitem")).toHaveCount(2)
    await expect(reading.getByText("Read twice")).toBeVisible()
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("the collection shows how far along a book being read is, and the bookmark moves", async ({ page, mock }) => {
    await ownerOn(page, mock, "/?view=library")
    await expect(page.locator("[data-reading-progress][aria-label='45% read']").first()).toBeAttached() // Pride and Prejudice, p. 214 of 480

    await page.goto("/books/b03")
    await hydrated(page)
    const now = (await openSection(page, "reading")).locator("[data-now-reading]")
    await expect(now.getByRole("progressbar", { name: "Reading progress" })).toHaveAttribute("aria-valuenow", "45")
    await now.getByRole("spinbutton", { name: "I am on page" }).fill("300")
    await now.getByRole("spinbutton", { name: "I am on page" }).press("Enter")
    await expect(now.getByRole("progressbar", { name: "Reading progress" })).toHaveAttribute("aria-valuenow", "63")
    expect(mock.requests).toContain("PATCH /api/v1/books/b03")
  })
})

test.describe("lending", () => {
  test("lends a book and takes it back; the open loan says since when", async ({ page, mock, problems }) => {
    await ownerOn(page, mock, "/books/b05")
    const lending = await openSection(page, "lending")
    await lending.getByRole("button", { name: "Lend it" }).click()
    const dialog = page.getByRole("dialog", { name: "Lend this book" })
    await dialog.getByLabel("Lent to").fill("Clara")
    await dialog.getByRole("button", { name: "Lend" }).click()
    await expect(dialog).toBeHidden()
    const card = lending.locator("[data-open-loan]")
    await expect(card).toContainText("Clara")
    await expect(card).toContainText("Lent")

    await card.getByRole("button", { name: "Returned" }).click()
    await expect(card).toBeHidden()
    await expect(lending.getByRole("list", { name: "Past loans" })).toContainText("Clara")
    await expect(lending.getByText("On your shelf.")).toBeVisible()
    expect(problems).toEqual([])
  })

  test("an overdue loan says so", async ({ page, mock }) => {
    await ownerOn(page, mock, "/books/b09")
    const card = (await openSection(page, "lending")).locator("[data-open-loan]")
    await expect(card).toContainText("Jonas")
    await expect(card.getByText("Overdue", { exact: true })).toBeVisible()
    await expect(card).toContainText(/Due.+ · \d+ \w+ overdue/)
  })

  test("the on-loan filter lists the books that are out, for the owner only", async ({ page, mock }) => {
    await ownerOn(page, mock, "/?view=list&on_loan=true")
    const books = page.getByRole("region", { name: "Books" })
    await expect(books.getByText("Neuromancer").first()).toBeVisible()
    await expect(books.getByText("A Wizard of Earthsea").first()).toBeVisible()
    await expect(books.getByText("2 books", { exact: true })).toBeVisible()
    const sidebar = page.getByRole("complementary", { name: "Filters" })
    const wide = (page.viewportSize()?.width ?? 0) >= 1024
    if (wide) await expect(sidebar.getByRole("checkbox", { name: "On loan" })).toBeChecked()

    mock.session.authed = false
    await page.goto("/?view=list&on_loan=true")
    await hydrated(page)
    await expect(page.getByRole("region", { name: "Books" }).getByText("12 books", { exact: true })).toBeVisible() // a visitor's list ignores it
    if (wide) await expect(sidebar.getByRole("checkbox", { name: "On loan" })).toHaveCount(0)
  })
})

test.describe("quotes", () => {
  test("adds, edits and deletes a quote", async ({ page, mock, problems }) => {
    await ownerOn(page, mock, "/books/b05")
    const quotes = await openSection(page, "quotes")
    await quotes.getByRole("button", { name: "Add a quote" }).click()
    const dialog = page.getByRole("dialog", { name: "Add a quote" })
    await dialog.getByRole("button", { name: "Add quote" }).click()
    await expect(dialog.getByRole("alert")).toContainText("passage")
    await dialog.getByLabel("Passage").fill("Light is the left hand of darkness.")
    await dialog.getByLabel("Page").fill("233")
    await dialog.getByRole("button", { name: "Add quote" }).click()
    await expect(dialog).toBeHidden()
    const list = quotes.getByRole("list", { name: "Quotes" })
    await expect(list).toContainText("Light is the left hand of darkness.")
    await expect(list).toContainText("p. 233")

    await list.getByRole("button", { name: /^Edit quote/ }).click()
    const edit = page.getByRole("dialog", { name: "Edit quote" })
    await edit.getByLabel("Note").fill("Tormer's Lay.")
    await edit.getByRole("button", { name: "Save" }).click()
    await expect(edit).toBeHidden()
    await expect(list).toContainText("Tormer's Lay.")

    await list.getByRole("button", { name: /^Delete quote/ }).click()
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click()
    await expect(quotes.getByRole("list", { name: "Quotes" })).toHaveCount(0)
    await expect(quotes.getByText(/Keep the lines worth remembering/)).toBeVisible()
    expect(problems).toEqual([])
  })
})

test.describe("what visitors see", () => {
  test("the review, the reading log and quotes without notes; never loans", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/books/b01")
    await hydrated(page)
    await expect(page.locator("[data-review]")).toContainText("A slow, enormous build")
    await expect(page.getByText("The owner’s review")).toBeVisible()
    const reading = await openSection(page, "reading")
    await expect(reading.getByText("Read twice")).toBeVisible()
    await expect(reading.getByText(/battered summer paperback/)).toHaveCount(0)
    await expect(reading.getByRole("button", { name: /Edit|Delete|Read again|Log a/ })).toHaveCount(0)
    await expect(section(page, "lending")).toHaveCount(0)
    await expect(page.getByText("Felix")).toHaveCount(0)

    await page.goto("/books/b03")
    await hydrated(page)
    const quotes = await openSection(page, "quotes")
    await expect(quotes.getByRole("listitem")).toHaveCount(3)
    await expect(quotes.getByText("The opening every reader knows.")).toHaveCount(0)

    await page.goto("/books/b04")
    await hydrated(page)
    await expect(page.getByRole("heading", { level: 1, name: "Neuromancer" })).toBeVisible()
    await expect(page.getByText("Anna")).toHaveCount(0)
    expect(problems).toEqual([])
  })

  test("the owner writes a review from the book page", async ({ page, mock }) => {
    await ownerOn(page, mock, "/books/b05")
    await page.getByRole("button", { name: "Write a review" }).click()
    const dialog = page.getByRole("dialog", { name: "Write a review" })
    await dialog.getByLabel("Your review").fill("Cold, strange and warm at the same time.")
    await dialog.getByRole("button", { name: "Save review" }).click()
    await expect(page.locator("[data-review]")).toContainText("Cold, strange and warm")
    await expect(page.getByText("Your review", { exact: true })).toBeVisible()
  })
})
