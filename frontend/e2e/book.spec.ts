import type { Page } from "@playwright/test"
import { expect, expectNoHorizontalScroll, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
const status = (page: Page) => page.getByTestId("reader-status")
const READY = /^Page \d+ of \d+$/

/**
 * One page turn: the label changes when the leaf has landed and the book moved to the neighbouring spread (keys are
 * ignored while a leaf is still in flight, so the next press must wait for that). Returns the new label.
 */
async function turnPage(page: Page, key: "ArrowRight" | "ArrowLeft"): Promise<string> {
  const previous = (await status(page).textContent()) ?? ""
  await page.keyboard.press(key)
  await expect(status(page)).not.toHaveText(previous)
  await expect(status(page)).toHaveText(READY)
  return (await status(page).textContent()) ?? ""
}

/** The reader plays a short opening animation; wait until the book has pages. */
async function openReader(page: Page, path: string) {
  await page.goto(path)
  await hydrated(page)
  await expect(page.getByRole("region", { name: /^Reading / })).toBeVisible()
  await expect(status(page)).toHaveText(READY, { timeout: 20_000 })
}

test.describe("preview", () => {
  test("opens from the collection, steps to the next book and closes with Escape", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    await page.getByRole("list", { name: "Books" }).getByRole("button").first().click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    const title = dialog.locator("h2:not(.sr-only)")
    const first = await title.textContent()
    await expect(dialog.getByRole("link", { name: "Open details" })).toHaveAttribute("href", /\/books\//)
    await dialog.getByRole("button", { name: "Next book" }).click()
    await expect(title).not.toHaveText(first ?? "")
    await expect(page).toHaveURL(/[?&]book=/)
    await page.keyboard.press("ArrowLeft")
    await expect(title).toHaveText(first ?? "")
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    expect(problems).toEqual([])
  })

  test("on a phone the drawer opens straight onto the cover, its swipe handle laid over it", async ({ page, mock }) => {
    void mock
    await page.setViewportSize({ width: 577, height: 1218 })
    await page.goto("/?view=list&book=b04")
    await hydrated(page)
    const popup = page.locator("[data-slot=drawer-popup]")
    await expect(popup).toBeVisible()
    // The handle used to take a 12 px band of its own above the cover, which read as empty space at the top of the sheet.
    const [sheet, content, handle] = await Promise.all(["[data-slot=drawer-popup]", "[data-slot=drawer-content]", "[data-slot=drawer-swipe-handle]"].map((s) => page.locator(s).boundingBox()))
    expect(content!.y - sheet!.y).toBeLessThanOrEqual(1) // the top border
    expect(handle!.y).toBeLessThan(content!.y + 2)
  })

  test("offers Read online to the owner for books with a readable copy, and nothing owner-only to visitors", async ({ page, mock }) => {
    await page.goto("/?book=b01")
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("button", { name: /Copy link/ })).toBeVisible()
    await expect(dialog.getByRole("link", { name: "Read online" })).toHaveCount(0)
    await expect(dialog.getByRole("link", { name: "Edit" })).toHaveCount(0)
    await expect(dialog.getByRole("button", { name: "Delete" })).toHaveCount(0)

    mock.session.authed = true
    await page.goto("/?book=b01")
    await hydrated(page)
    await expect(dialog.getByRole("link", { name: "Read online" })).toHaveAttribute("href", "/books/b01/read")
  })

  test("the owner can edit and must confirm before deleting", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/?book=b01")
    const dialog = page.getByRole("dialog")
    await expect(dialog.getByRole("link", { name: "Edit" })).toBeVisible()
    await dialog.getByRole("button", { name: "Delete" }).click()
    const confirm = page.getByRole("alertdialog")
    await expect(confirm).toContainText("Delete")
    await confirm.getByRole("button", { name: "Keep it" }).click()
    await expect(confirm).toBeHidden()
    await expect(dialog).toBeVisible()
  })
})

test.describe("detail page", () => {
  test("deep link renders the book with its sections, no errors and no horizontal scroll", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/books/b01")
    await expect(page.getByRole("heading", { level: 1, name: "Dune" })).toBeVisible()
    for (const name of ["About", "Digital copies"]) await expect(page.getByRole("heading", { level: 2, name })).toBeVisible()
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("on a phone the hero's figures share a row while they fit, and wrap only when they run out of width", async ({ page, mock }) => {
    mock.session.authed = true
    const figures = page.locator("dl", { has: page.getByRole("term").filter({ hasText: /^Rating$/ }) }).first().getByRole("term")
    const rows = async () => {
      const tops = await figures.evaluateAll((terms) => terms.map((t) => Math.round(t.closest("div")!.getBoundingClientRect().top)))
      return new Set(tops).size
    }
    await page.setViewportSize({ width: 577, height: 1000 })
    await page.goto("/books/b04")
    await hydrated(page)
    await expect(figures).toHaveText(["Pages", "Rating", "Digital copy"])
    expect(await rows()).toBe(1) // was a fixed two columns below 640 px: "Digital copy" sat alone on a second row
    await page.setViewportSize({ width: 320, height: 1000 })
    await expect.poll(rows).toBe(2)
    await expectNoHorizontalScroll(page)
  })

  test("keeps what the owner paid and their digital copies from visitors, and shows both to the owner", async ({ page, mock }) => {
    await page.goto("/books/b01")
    await expect(page.getByRole("heading", { level: 1, name: "Dune" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "About" })).toBeVisible()
    await expect(page.getByRole("heading", { level: 2, name: "Digital copies" })).toHaveCount(0)
    await expect(page.getByRole("link", { name: "Read online" })).toHaveCount(0)
    await expect(page.getByText(/against the .* paid/)).toHaveCount(0)

    mock.session.authed = true
    await page.reload()
    await hydrated(page)
    await expect(page.getByRole("heading", { level: 2, name: "Digital copies" })).toBeVisible()
    await expect(page.getByText(/against the .*14[.,]90.* paid/)).toHaveCount(1)
  })

  test("hides owner controls from visitors and shows them to the owner", async ({ page, mock }) => {
    await page.goto("/books/b01")
    await expect(page.getByRole("heading", { level: 1, name: "Dune" })).toBeVisible()
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Delete" })).toHaveCount(0)
    await expect(page.getByText("Choose files")).toHaveCount(0)
    await expect(page.getByRole("slider", { name: "Rating" })).toHaveCount(0)

    mock.session.authed = true
    await page.reload()
    await hydrated(page)
    await expect(page.getByRole("link", { name: "Edit" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Delete", exact: true }).first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Choose files" })).toBeAttached()
    await expect(page.getByRole("slider", { name: "Rating" }).first()).toBeVisible()
  })

  test("a session that ended is noticed at the next change: owner controls go and the owner is told", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/books/b01")
    await hydrated(page)
    await expect(page.getByRole("link", { name: "Edit" })).toBeVisible()

    mock.session.authed = false // the cookie expired meanwhile
    const rating = page.getByRole("slider", { name: "Rating" }).first()
    await rating.focus()
    await page.keyboard.press("ArrowLeft") // Dune is already at 5 stars, so only a step down is a change

    await expect(page.getByText(/You were signed out/)).toBeVisible()
    await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0)
    await expect(page.getByRole("slider", { name: "Rating" })).toHaveCount(0)
  })

  test("Read online leads to the reader", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/books/b04")
    await hydrated(page)
    await page.getByRole("link", { name: "Read online" }).first().click()
    await expect(page).toHaveURL(/\/books\/b04\/read/)
    await expect(page.getByRole("region", { name: /^Reading / })).toBeVisible()
  })
})

test.describe("reader", () => {
  test("turns pages with the keyboard and remembers the place after a reload (TXT)", async ({ page, mock, problems }) => {
    mock.session.authed = true // digital copies are the owner's
    await openReader(page, "/books/b03/read?file=f03b")
    await page.keyboard.press("ArrowRight") // the first key press skips the opening animation
    const before = await status(page).textContent()
    await turnPage(page, "ArrowRight")
    await turnPage(page, "ArrowRight")
    const moved = await turnPage(page, "ArrowRight")
    expect(moved).not.toBe(before)
    await page.reload()
    await expect(status(page)).toHaveText(moved, { timeout: 20_000 })
    await page.keyboard.press("ArrowLeft") // skips the opening animation again
    await turnPage(page, "ArrowLeft")
    expect(problems).toEqual([])
  })

  test("opens a Markdown file", async ({ page, mock }) => {
    mock.session.authed = true // digital copies are the owner's
    await openReader(page, "/books/b04/read")
    await expect(page.getByRole("region", { name: /Reading Neuromancer/ })).toBeVisible()
  })

  test("opens an EPUB and lists its chapters", async ({ page, mock, problems }) => {
    mock.session.authed = true // digital copies are the owner's
    await openReader(page, "/books/b01/read")
    await page.mouse.move(300, 300) // the toolbar fades away while reading; moving the pointer brings it back
    await page.getByRole("button", { name: /Contents/i }).first().click()
    await expect(page.getByRole("dialog").getByText(/Chapter 1/).first()).toBeVisible()
    expect(problems).toEqual([])
  })

  test("opens a PDF and draws the page", async ({ page, mock, problems }) => {
    mock.session.authed = true // digital copies are the owner's
    await openReader(page, "/books/b03/read?file=f03a")
    await expect(page.locator("canvas").first()).toBeVisible()
    await page.keyboard.press("ArrowRight")
    expect(problems).toEqual([])
  })

  test("asks which copy to open when a book has several", async ({ page, mock }) => {
    mock.session.authed = true // digital copies are the owner's
    await page.goto("/books/b03/read")
    await hydrated(page)
    await expect(page.getByText("Choose a copy")).toBeVisible()
    await page.getByRole("button", { name: /pride-and-prejudice\.txt/ }).click()
    await expect(page).toHaveURL(/file=f03b/)
  })

  test("closing returns to the book", async ({ page, mock }) => {
    mock.session.authed = true // digital copies are the owner's
    await openReader(page, "/books/b04/read")
    await page.keyboard.press("Escape")
    await expect(page).toHaveURL(/\/books\/b04$/)
  })
})

test.describe("tab titles", () => {
  test("the tab names the book on its detail, edit and reader pages, and says when it does not exist", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/books/b01")
    await expect(page).toHaveTitle("Dune · Codex")
    await page.goto("/books/b01/edit")
    await expect(page).toHaveTitle("Edit Dune · Codex")
    await page.goto("/books/b01/read")
    await expect(page).toHaveTitle("Reading Dune · Codex")
    await page.goto("/books/no-such-book")
    await expect(page).toHaveTitle("Book not found · Codex")
  })
})
