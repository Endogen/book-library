import type { Page } from "@playwright/test"
import { expect, expectNoHorizontalScroll, test } from "./support/test"

const VIEWS = ["List", "Shelf", "Library"] as const
type View = (typeof VIEWS)[number]

/** Server HTML is visible before React attaches; wait for the flag set by <Providers> before interacting. */
const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** Below md the list is a stack of cards, not a table. */
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768

const switcher = (page: Page) => page.getByRole("group", { name: "Collection view" })
const chooseView = (page: Page, view: View) => switcher(page).getByRole("button", { name: `${view} view` }).click()

/** The first thing each view renders for a book: a table row, a card, a spine, a poster. */
function bookTargets(page: Page, view: View) {
  if (view === "Shelf") return page.locator("[data-shelf-book]")
  if (view === "Library") return page.locator("[data-poster]")
  return isPhone(page) ? page.getByRole("list", { name: "Books" }).getByRole("listitem") : page.locator("[data-list-row]")
}

/** Heading labels as written (innerText would apply the CSS uppercase). */
const headerTexts = async (page: Page) => (await page.getByRole("columnheader").evaluateAll((els) => els.map((e) => e.textContent?.trim() ?? ""))).filter(Boolean)
const rowTitles = async (page: Page) => (await page.locator("[data-list-row] button.font-display").allInnerTexts()).map((t) => t.trim())

async function openColumns(page: Page) {
  await page.getByRole("button", { name: /^Columns/ }).click()
  await expect(page.getByRole("heading", { name: "Columns", level: 2 })).toBeVisible()
}

test.describe("switching views", () => {
  test("the switcher changes the view, the URL and what is rendered, with no console errors", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    for (const view of VIEWS) {
      await chooseView(page, view)
      await expect(page).toHaveURL(new RegExp(`[?&]view=${view.toLowerCase()}`))
      await expect(switcher(page).getByRole("button", { name: `${view} view` })).toHaveAttribute("aria-pressed", "true")
      await expect(bookTargets(page, view).first()).toBeVisible()
      await expectNoHorizontalScroll(page)
    }
    expect(problems).toEqual([])
  })

  test("the chosen view keeps its highlight (box and brass underline) once the switch has settled", async ({ page, mock }) => {
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    for (const view of ["Shelf", "Library", "List", "List"] as const) {
      await chooseView(page, view)
      await expect(switcher(page).getByRole("button", { name: `${view} view` })).toHaveAttribute("aria-pressed", "true")
      // The highlight slides over with a spring, which the browser's animation engine cannot see: read its opacity until it
      // has not changed for a good number of frames, then it must be fully visible.
      const settled = await page.waitForFunction(() => {
        const pill = document.querySelector('[role="group"][aria-label="Collection view"] button[aria-pressed="true"] [data-view-pill]')
        const state = window as unknown as { __pill?: { value: string; frames: number } }
        const value = pill ? getComputedStyle(pill).opacity : "missing"
        state.__pill = { value, frames: state.__pill?.value === value ? state.__pill.frames + 1 : 0 }
        return state.__pill.frames >= 30 ? value : false
      }, undefined, { polling: "raf" })
      expect(await settled.jsonValue(), `highlight after choosing ${view}`).toBe("1")
    }
  })

  test("keys 1, 2 and 3 pick a view, unless you are typing", async ({ page, mock }) => {
    void mock
    await page.goto("/?view=library")
    await hydrated(page)
    // The page's handler attaches when the collection hydrates, a moment after the app-wide flag: retry the first press.
    await expect(async () => {
      await page.keyboard.press("1")
      await expect(page).toHaveURL(/[?&]view=list/, { timeout: 1000 })
    }).toPass()
    await page.keyboard.press("2")
    await expect(page).toHaveURL(/[?&]view=shelf/)
    await page.keyboard.press("3")
    await expect(page).toHaveURL(/[?&]view=library/)
    await page.getByRole("searchbox", { name: "Search the collection" }).focus()
    await page.keyboard.type("1")
    await expect(page).not.toHaveURL(/[?&]view=list/)
  })
})

test.describe("scroll memory", () => {
  test("each view remembers where you were, and a view you have not visited starts at the top", async ({ page, mock }) => {
    void mock
    // Big covers and tall rows make the 12 mock books taller than the screen on every device.
    await page.addInitScript(() => {
      window.localStorage.setItem("codex.library.density", "l")
      window.localStorage.setItem("codex.list.config", JSON.stringify({ columns: ["cover", "title", "authors"], widths: {}, density: "spacious" }))
    })
    await page.goto("/?view=library")
    await hydrated(page)
    await expect(page.locator("[data-poster]").first()).toBeVisible()
    const scrollY = () => page.evaluate(() => Math.round(window.scrollY))
    const near = (target: number) => expect.poll(scrollY, { timeout: 5000 }).toBeGreaterThan(target - 40)

    await page.evaluate(() => window.scrollTo(0, 400))
    await near(400)
    await chooseView(page, "List")
    await expect(bookTargets(page, "List").first()).toBeVisible()
    await expect.poll(scrollY).toBeLessThan(60)

    await page.evaluate(() => window.scrollTo(0, 250))
    await near(250)
    await chooseView(page, "Library")
    await near(400)
    await expect.poll(scrollY).toBeLessThan(440)
    await chooseView(page, "List")
    await near(250)
    await expect.poll(scrollY).toBeLessThan(290)
  })
})

test.describe("the library banner", () => {
  test("shows the featured book when switched on and goes away when off", async ({ page, mock }) => {
    void mock
    await page.goto("/?view=library")
    await hydrated(page)
    const banner = page.getByRole("region", { name: "Featured book" })
    await expect(banner).toHaveCount(0)
    const toggle = page.getByRole("radiogroup", { name: "Banner" })
    await toggle.getByRole("radio", { name: "On" }).click()
    await expect(banner).toBeVisible()
    // Nothing hovered yet: the banner features the first book of the list.
    await expect(banner.getByRole("heading", { level: 2 })).toHaveText((await page.locator("[data-poster] .cx-caption-title").first().textContent()) ?? "")
    await toggle.getByRole("radio", { name: "Off" }).click()
    await expect(banner).toHaveCount(0)
  })
})

test.describe("announcing the result count", () => {
  for (const view of VIEWS) {
    test(`in the ${view} view a screen reader hears the count after a search, and nothing on first load`, async ({ page, mock }) => {
      void mock
      await page.goto(`/?view=${view.toLowerCase()}`)
      await hydrated(page)
      await expect(bookTargets(page, view).first()).toBeVisible()
      const live = page.getByTestId("result-announcer")
      await expect(live).toHaveAttribute("aria-live", "polite")
      await expect(live).toBeEmpty()
      const search = page.getByRole("searchbox", { name: "Search the collection" })
      // Real keystrokes: WebKit's synthetic `fill` on type=search never reaches React's onChange.
      await search.pressSequentially("dune")
      await expect(live).toHaveText("1 book")
      await search.clear()
      await search.pressSequentially("zzqx")
      await expect(live).toHaveText("No books match")
    })
  }
})

test.describe("opening a book", () => {
  for (const view of VIEWS) {
    test(`from the ${view} view`, async ({ page, mock }) => {
      void mock
      await page.goto(`/?view=${view.toLowerCase()}`)
      await hydrated(page)
      const first = bookTargets(page, view).first()
      await expect(first).toBeVisible()
      // Spines and posters are themselves the button; a table row's title is one; a phone card has one inside.
      const target = view !== "List" ? first : isPhone(page) ? first.getByRole("button").first() : first.locator("button.font-display")
      await target.click()
      const dialog = page.getByRole("dialog")
      await expect(dialog).toBeVisible()
      await expect(page).toHaveURL(/[?&]book=/)
      await page.keyboard.press("Escape")
      await expect(dialog).toBeHidden()
    })
  }
})

test.describe("keyboard entry", () => {
  const entries = [
    { name: "library grid", url: "/?view=library", item: "[data-poster]", layout: null },
    { name: "library rails", url: "/?view=library", item: "[data-poster]", layout: "rails" },
    { name: "shelf", url: "/?view=shelf", item: "[data-shelf-book]", layout: null },
  ] as const
  for (const { name, url, item, layout } of entries) {
    test(`the ${name} keeps one Tab stop when the book that held it is filtered out`, async ({ page, mock }) => {
      test.skip(isPhone(page), "needs a keyboard")
      void mock
      if (layout) await page.addInitScript((value) => window.localStorage.setItem("codex.library.layout", value), layout)
      await page.goto(url)
      await hydrated(page)
      const books = page.locator(item)
      await books.first().focus()
      await page.keyboard.press("ArrowRight")
      const moved = await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))
      expect(moved).not.toBe(await books.first().getAttribute("aria-label"))
      // The book the arrow moved to is not "Dune": searching for Dune removes it from the list, and with it the Tab stop.
      await page.evaluate((to) => (window as unknown as { next: { router: { replace: (url: string) => void } } }).next.router.replace(to), `${url}&q=Dune`)
      await expect(page).toHaveURL(/[?&]q=Dune/)
      await expect(books.first()).toHaveAttribute("aria-label", /^Dune/)
      await expect(page.locator(`${item}[tabindex="0"]`)).toHaveCount(1)
    })
  }
})

test.describe("touch", () => {
  for (const view of ["Library", "Shelf"] as const) {
    test(`in the ${view} view the first tap peeks at a book and the second opens it`, async ({ page, mock, hasTouch }) => {
      test.skip(!hasTouch, "needs a touch screen")
      void mock
      await page.goto(`/?view=${view.toLowerCase()}`)
      await hydrated(page)
      const target = bookTargets(page, view).first()
      await expect(target).toBeVisible()
      await target.tap()
      // The poster carries the flag itself; on the shelf it sits on the spine's wrapper.
      await expect(target.locator("xpath=ancestor-or-self::*[@data-active][1]")).toHaveAttribute("data-active", "true")
      await expect(page.getByRole("dialog")).toHaveCount(0)
      await target.tap()
      await expect(page.getByRole("dialog")).toBeVisible()
      await expect(page).toHaveURL(/[?&]book=/)
    })
  }
})

test.describe("the list", () => {
  test("is a real table with sortable, resizable headings", async ({ page, mock, problems }) => {
    test.skip(isPhone(page), "phones get cards")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    await expect(page.getByRole("table", { name: "Books" })).toBeVisible()
    expect(await headerTexts(page)).toEqual(["Cover", "Title", "Authors", "Published", "Pages", "Rating", "Reading status", "Tags"])

    const title = page.getByRole("columnheader", { name: /Title/ })
    await title.getByRole("button").click()
    await expect(page).toHaveURL(/[?&]sort=title(&|$)/)
    await expect(title).toHaveAttribute("aria-sort", "ascending")
    const ascending = await rowTitles(page)
    expect(ascending).toEqual([...ascending].sort((a, b) => a.localeCompare(b)))

    await title.getByRole("button").click()
    await expect(page).toHaveURL(/[?&]sort=-title/)
    await expect(title).toHaveAttribute("aria-sort", "descending")
    await expect(page.locator("[data-list-row] button.font-display").first()).toHaveText(ascending[ascending.length - 1])
    expect(problems).toEqual([])
  })

  test("widths can be changed from the keyboard and are remembered", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones get cards")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const handle = page.getByRole("separator", { name: "Resize Title" })
    const before = Number(await handle.getAttribute("aria-valuenow"))
    await handle.focus()
    await page.keyboard.press("Shift+ArrowRight")
    await expect(handle).toHaveAttribute("aria-valuenow", String(before + 40))
    await page.reload()
    await expect(page.getByRole("separator", { name: "Resize Title" })).toHaveAttribute("aria-valuenow", String(before + 40))
  })

  test("columns can be shown, hidden and reordered, and the choice survives a reload", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones get cards (covered below)")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)

    await openColumns(page)
    await page.getByRole("checkbox", { name: "Show Publisher" }).click()
    await page.getByRole("button", { name: "Hide Rating" }).click()
    await page.getByRole("button", { name: "Move Authors up" }).click()
    await page.keyboard.press("Escape")

    const expected = ["Cover", "Authors", "Title", "Published", "Pages", "Reading status", "Tags", "Publisher"]
    const names = () => headerTexts(page)
    await expect.poll(names).toEqual(expected)

    await page.reload()
    await expect.poll(names).toEqual(expected)

    await openColumns(page)
    await page.getByRole("button", { name: "Reset" }).click()
    await expect.poll(names).toEqual(["Cover", "Title", "Authors", "Published", "Pages", "Rating", "Reading status", "Tags"])
  })

  test("a column that is not in the list payload is fetched for the rows on screen", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones get cards")
    await page.goto("/?view=list")
    await hydrated(page)
    expect(mock.requests.filter((r) => /GET \/api\/v1\/books\/[^/?]+$/.test(r))).toHaveLength(0)
    await openColumns(page)
    await page.getByRole("checkbox", { name: "Show Edition" }).click()
    await expect.poll(() => mock.requests.filter((r) => /GET \/api\/v1\/books\/[^/?]+$/.test(r)).length).toBeGreaterThan(0)
  })

  test("signed in, the column list is saved to the account and wins over this device", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones get cards")
    mock.session.authed = true
    await page.goto("/?view=list")
    await hydrated(page)
    await openColumns(page)
    await page.getByRole("checkbox", { name: "Show Publisher" }).click()
    await expect.poll(() => mock.requests.filter((r) => r === "PUT /api/v1/settings").length).toBe(1)
    await page.evaluate(() => window.localStorage.removeItem("codex.list.config"))
    await page.reload()
    await expect.poll(() => headerTexts(page)).toContain("Publisher")
  })

  test("exports the visible columns as CSV", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones get cards")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const download = page.waitForEvent("download")
    await page.getByRole("button", { name: /Export .* as CSV/ }).click()
    const file = await download
    expect(file.suggestedFilename()).toMatch(/^codex-books-\d{4}-\d{2}-\d{2}\.csv$/)
    const path = await file.path()
    const text = (await import("node:fs")).readFileSync(path, "utf8").replace(/^﻿/, "")
    const [head, ...lines] = text.split("\r\n")
    expect(head).toBe("Title,Authors,Published,Pages,Rating,Reading status,Tags")
    expect(lines.length).toBeGreaterThan(0)
  })

  test("phones show a card per book with the first columns the owner chose", async ({ page, mock }) => {
    test.skip(!isPhone(page), "tables on wider screens")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const card = page.getByRole("list", { name: "Books" }).getByRole("listitem").first()
    await expect(card).toBeVisible()
    await expect(card.locator("dt")).toHaveText(["Published", "Pages", "Rating"])
    await openColumns(page)
    await page.getByRole("button", { name: "Hide Published" }).click()
    await expect(card.locator("dt")).toHaveText(["Pages", "Rating", "Reading status"])
    await expectNoHorizontalScroll(page)
  })
})

test.describe("selection in the list", () => {
  test("checkboxes, shift-range and select-all work, and keyboard rows toggle with Space", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones select through the toolbar (covered in the library view)")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const rows = page.locator("[data-list-row]")
    const checkbox = (i: number) => rows.nth(i).getByRole("checkbox")

    await checkbox(0).click()
    await expect(page.getByText("1 selected")).toBeVisible()
    await expect(rows.nth(0)).toHaveAttribute("aria-selected", "true")

    await checkbox(3).click({ modifiers: ["Shift"] })
    await expect(page.getByText("4 selected")).toBeVisible()
    await expect(rows.nth(2)).toHaveAttribute("aria-selected", "true")

    await rows.nth(5).focus()
    await page.keyboard.press("Space")
    await expect(page.getByText("5 selected")).toBeVisible()
    await page.keyboard.press("Space")
    await expect(page.getByText("4 selected")).toBeVisible()

    const all = page.getByRole("checkbox", { name: "Select all loaded books" })
    await all.click()
    await expect(page.getByText(/^12 selected$/)).toBeVisible()
    await all.click()
    await expect(page.getByRole("region", { name: "Bulk actions" })).toBeHidden()
  })

  test("the bulk bar is on screen as soon as selection starts, at the top of a long page and while scrolling", async ({ page, mock }) => {
    void mock
    // The mock library is short: a low window makes sure the page is longer than the screen on every device.
    await page.setViewportSize({ width: page.viewportSize()?.width ?? 1280, height: 500 })
    await page.goto("/?view=library")
    await hydrated(page)
    await page.getByRole("button", { name: /^Select/ }).click()
    const bar = page.getByRole("region", { name: "Bulk actions" })
    await expect(bar).toBeVisible()
    // Playwright counts an element as visible even when it is far below the fold: check that it lies inside the window.
    const inWindow = () =>
      bar.evaluate((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        return top >= 0 && bottom <= window.innerHeight
      })
    await expect.poll(inWindow, { message: "bar inside the window at the top of the page" }).toBe(true)
    await page.evaluate(() => window.scrollTo(0, 1500))
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(200)
    await expect.poll(inWindow, { message: "bar inside the window after scrolling" }).toBe(true)
  })

  test("a signed-in owner tags the selected books in one go, then takes the tag off again", async ({ page, mock }) => {
    test.skip(isPhone(page), "phones select through the toolbar (covered in the library view)")
    mock.session.authed = true
    await page.goto("/?view=list")
    await hydrated(page)
    const rows = page.locator("[data-list-row]")
    await rows.nth(0).getByRole("checkbox").click()
    await rows.nth(1).getByRole("checkbox").click()
    const bar = page.getByRole("region", { name: "Bulk actions" })
    await bar.getByRole("button", { name: "Tag" }).click()
    const dialog = page.getByRole("dialog", { name: "Tag 2 books" })
    await dialog.getByLabel("Tags").fill("to-lend, gift")
    await dialog.getByRole("button", { name: "Add tags" }).click()
    await expect(page.getByText("Tagged 2 books.")).toBeVisible()
    await expect(bar).toBeHidden()

    // a new tag goes last, so a narrow column may show it as "+N"; the cell's tooltip lists every tag
    const lent = (i: number) => rows.nth(i).locator('[title*="to-lend"]')
    for (const i of [0, 1]) await expect(lent(i)).toHaveCount(1)
    await expect(lent(2)).toHaveCount(0)

    await rows.nth(0).getByRole("checkbox").click()
    await rows.nth(1).getByRole("checkbox").click()
    await bar.getByRole("button", { name: "Tag" }).click()
    await dialog.getByLabel("Tags").fill("to-lend")
    await dialog.getByRole("button", { name: "Remove tags" }).click()
    await expect(page.getByText("Untagged 2 books.")).toBeVisible()
    for (const i of [0, 1]) await expect(lent(i)).toHaveCount(0)
  })

  test("a visitor with an owner-only filter in the link still sees the list, without price columns, price sort or the digital-copy filter", async ({ page, mock }) => {
    test.skip(isPhone(page), "the column picker and the sort menu are the same on a phone; the table is not")
    void mock
    await page.goto("/?view=list&has_file=true&price_min=1&sort=-price")
    await hydrated(page)
    await expect(page.locator("[data-list-row]").first()).toBeVisible()
    await expect(page.getByText("Has digital copy")).toHaveCount(0)

    await page.getByRole("button", { name: /^Sort:/ }).click()
    await expect(page.getByRole("menuitemradio", { name: "Rarest" })).toBeVisible()
    await expect(page.getByRole("menuitemradio", { name: "Most valuable" })).toHaveCount(0)
    await page.keyboard.press("Escape")

    await openColumns(page)
    const picker = page.getByRole("dialog").or(page.locator("[data-slot=popover-content]")).last()
    await expect(picker).toContainText("Condition")
    for (const hidden of ["Paid", "Bought at", "Lent to", "Notes", "Digital copy"]) await expect(picker.getByText(hidden, { exact: true })).toHaveCount(0)
  })

  test("arrow keys move between rows and Enter opens the book", async ({ page, mock }) => {
    test.skip(isPhone(page), "needs a keyboard")
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const rows = page.locator("[data-list-row]")
    await rows.first().focus()
    await page.keyboard.press("ArrowDown")
    await expect(rows.nth(1)).toBeFocused()
    await page.keyboard.press("End")
    await expect(rows.last()).toBeFocused()
    await page.keyboard.press("Home")
    await expect(rows.first()).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(page.getByRole("dialog")).toBeVisible()
  })
})
