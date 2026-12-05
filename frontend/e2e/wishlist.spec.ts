import type { Page } from "@playwright/test"
import { MOCK_CODES } from "../fixtures/lookup"
import { hydrated, typeBarcode } from "./support/add"
import { expect, expectNoHorizontalScroll, test } from "./support/test"

/** Below 768px the header's button gives way to the floating "+", which opens the same dialog on this page. */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768

const rows = (page: Page) => page.getByTestId("wish-row")
const row = (page: Page, title: string) => rows(page).filter({ has: page.getByRole("heading", { name: title }) })

async function openWishlist(page: Page) {
  await page.goto("/wishlist")
  await hydrated(page)
  await expect(rows(page).first()).toBeVisible()
}

async function openAddDialog(page: Page) {
  if (isPhone(page)) await page.getByRole("button", { name: "Add a wanted book" }).last().click()
  else await page.getByRole("button", { name: "Add a wanted book" }).click()
  const dialog = page.getByRole("dialog", { name: "Add a wanted book" })
  await expect(dialog).toBeVisible()
  return dialog
}

test.describe("wishlist", () => {
  test("is the owner's only: visitors get no menu entry and a sign-in prompt", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    await expect(page.getByRole("link", { name: "Wishlist" })).toHaveCount(0)
    await page.goto("/wishlist")
    await hydrated(page)
    await expect(page.getByRole("heading", { name: "The wishlist is private" })).toBeVisible()
    expect(mock.requests.filter((r) => r.startsWith("GET /api/v1/wishlist"))).toEqual([])
  })

  test("lists the wishes with their totals, filters by priority and sorts by price", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/")
    await hydrated(page)
    await page.getByRole("link", { name: "Wishlist" }).first().click()
    await expect(page).toHaveURL(/\/wishlist$/)
    await expect(rows(page)).toHaveCount(6)
    await expect(page.getByTestId("wish-ledger")).toContainText("6")
    await expect(row(page, "The Gormenghast Novels")).toContainText("At your price")
    await expect(row(page, "The Waves")).toContainText("over your")
    await expect(row(page, "The Left Hand of Darkness")).toContainText("in your collection now")
    await expectNoHorizontalScroll(page)

    await page.getByRole("group", { name: "Show priority" }).getByRole("button", { name: /^High/ }).click()
    await expect(page).toHaveURL(/priority=high/)
    await expect(rows(page)).toHaveCount(2)

    await page.getByRole("group", { name: "Show priority" }).getByRole("button", { name: /^All/ }).click()
    await page.getByRole("combobox", { name: "Sort the wishlist" }).click()
    await page.getByRole("option", { name: "Price, lowest first" }).click()
    await expect(page).toHaveURL(/sort=price/)
    // Cheapest first; The Waves and Wolf Hall both cost 12.99, and the higher priority wins the tie.
    await expect(rows(page).first()).toContainText("The Waves")
    await expect(rows(page).nth(1)).toContainText("Wolf Hall")
    expect(problems).toEqual([])
  })

  test("adds a book by its ISBN, with priority and the price the owner would pay", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openWishlist(page)
    const dialog = await openAddDialog(page)
    await dialog.getByRole("button", { name: "Type or paste" }).click() // touch screens open on the camera
    await dialog.getByLabel("ISBN or barcode number").fill(MOCK_CODES.everywhere)
    await dialog.getByRole("button", { name: "Look it up" }).click()
    await expect(dialog.getByTestId("wish-preview-title")).toHaveText("Piranesi")
    // A different edition of a book the collection has: a warning, not a stop.
    await expect(dialog.getByTestId("wish-duplicate")).toContainText("You own a book with this title")
    await dialog.getByRole("radio", { name: /High/ }).check({ force: true })
    await dialog.getByRole("textbox", { name: "I'd pay up to" }).fill("15")
    await dialog.getByRole("button", { name: "Add to wishlist" }).click()
    await expect(dialog).toBeHidden()
    await expect(page).not.toHaveURL(/add=/)
    await expect(row(page, "Piranesi")).toContainText("High priority")
    expect(mock.api.handle({ method: "GET", pathname: "/api/v1/wishlist", search: new URLSearchParams(), body: null, session: { authed: true } }).json).toMatchObject({ total: 7 })
    expect(problems).toEqual([])
  })

  test("finds a book by title when there is no ISBN at hand", async ({ page, mock }) => {
    mock.session.authed = true
    await openWishlist(page)
    const dialog = await openAddDialog(page)
    await dialog.getByRole("tab", { name: "Search by title" }).click()
    await expect(page).toHaveURL(/add=search/)
    await dialog.getByRole("textbox", { name: "Title" }).fill("Things Fall Apart")
    await dialog.getByRole("button", { name: "Search" }).click()
    await dialog.getByRole("list", { name: "Search results" }).getByRole("button").first().click()
    await expect(dialog.getByTestId("wish-preview-title")).toHaveText("Things Fall Apart")
    await dialog.getByRole("button", { name: "Add to wishlist" }).click()
    await expect(row(page, "Things Fall Apart")).toBeVisible()
  })

  test("an ISBN nobody knows continues by hand with the ISBN kept", async ({ page, mock }) => {
    mock.session.authed = true
    await openWishlist(page)
    const dialog = await openAddDialog(page)
    await dialog.getByRole("button", { name: "Type or paste" }).click()
    await dialog.getByLabel("ISBN or barcode number").fill(MOCK_CODES.unknown)
    await dialog.getByRole("button", { name: "Look it up" }).click()
    await expect(dialog.getByTestId("wish-no-match")).toBeVisible()
    await dialog.getByRole("button", { name: "Enter it by hand" }).click()
    await expect(dialog.getByLabel("ISBN (optional)")).toHaveValue(MOCK_CODES.unknown)
    await dialog.getByLabel(/^Title/).fill("A Small Press Book")
    await dialog.getByRole("button", { name: "Continue" }).click()
    await dialog.getByRole("button", { name: "Add to wishlist" }).click()
    await expect(row(page, "A Small Press Book")).toBeVisible()
  })

  test("bought it: the wish moves into the collection with its details, without retyping", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await openWishlist(page)
    await row(page, "The Gormenghast Novels").getByRole("button", { name: "Bought The Gormenghast Novels" }).click()
    const dialog = page.getByRole("dialog", { name: "Move to your collection" })
    await expect(dialog.getByRole("textbox", { name: "Price paid" })).toHaveValue("18.50")
    await dialog.getByLabel("Where").fill("Foyles")
    await dialog.getByRole("button", { name: "Add to collection" }).click()
    await expect(dialog).toBeHidden()
    await expect(row(page, "The Gormenghast Novels")).toHaveCount(0)
    await expect(page.getByText("“The Gormenghast Novels” is in your collection")).toBeVisible()
    const book = mock.api.books.find((b) => b.title === "The Gormenghast Novels")
    expect(book).toMatchObject({ authors: ["Mervyn Peake"], publisher: "Vintage", buy_price: 18.5, bought_at: "Foyles" })
    expect(problems).toEqual([])
  })

  test("removing a wish can be undone", async ({ page, mock }) => {
    mock.session.authed = true
    await openWishlist(page)
    await row(page, "Wolf Hall").getByRole("button", { name: "More for Wolf Hall" }).click()
    await page.getByRole("menuitem", { name: "Remove from wishlist" }).click()
    await expect(row(page, "Wolf Hall")).toHaveCount(0)
    await page.getByRole("button", { name: "Undo" }).click()
    await expect(row(page, "Wolf Hall")).toBeVisible()
  })

  test("the add wizard can put a scanned book on the wishlist instead", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/add/barcode")
    await hydrated(page)
    await typeBarcode(page, MOCK_CODES.fallback)
    await page.getByRole("button", { name: "Look it up" }).click()
    await page.getByTestId("wish-instead").click()
    await expect(page.getByText("“Die Wand” is on your wishlist")).toBeVisible()
    await expect(page.getByTestId("scan-panel")).toBeVisible()
    await page.goto("/wishlist")
    await expect(row(page, "Die Wand")).toBeVisible()
  })
})
