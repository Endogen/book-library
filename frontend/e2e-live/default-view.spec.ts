import { test, type Page } from "@playwright/test"
import { apiFor, expect, hydrated, isPhone, LIVE, signIn } from "./support"

/** The default view and the top-bar view switcher against a REAL backend with the 64 demo books. */

const switcher = (page: Page) => page.getByRole("group", { name: "Collection view" })
const chooseView = (page: Page, view: string) => switcher(page).getByRole("button", { name: `${view} view` }).click()
const shownView = (page: Page) => page.locator("[data-collection-view]").first()
const card = (page: Page, label: string) => page.getByRole("radiogroup", { name: "Default view" }).locator("label", { hasText: label })
const radio = (page: Page, label: string) => page.getByRole("radiogroup", { name: "Default view" }).getByRole("radio", { name: new RegExp(`^${label}`) })

/** The first thing each view renders for a book: a table row, a card, a spine, a poster. */
function bookTargets(page: Page, view: string) {
  if (view === "Shelf") return page.locator("[data-shelf-book]")
  if (view === "Library") return page.locator("[data-poster]")
  return isPhone(page) ? page.getByRole("list", { name: "Books" }).getByRole("listitem") : page.locator("[data-list-row]")
}

async function withAccountDefault(view: string, run: () => Promise<void>) {
  const api = await apiFor(LIVE.a)
  const read = async () => ((await (await api.get("/api/v1/settings")).json()) as { ui: { default_view: string } }).ui.default_view
  const original = await read()
  try {
    const res = await api.put("/api/v1/settings", { data: { ui: { default_view: view } } })
    expect(res.ok()).toBeTruthy()
    await run()
  } finally {
    await api.put("/api/v1/settings", { data: { ui: { default_view: original } } })
    await api.dispose()
  }
}

test.describe("default view (real backend)", () => {
  test("a Settings card saves to the account at once and switches this device", async ({ page }) => {
    const api = await apiFor(LIVE.a)
    const read = async () => ((await (await api.get("/api/v1/settings")).json()) as { ui: { default_view: string } }).ui.default_view
    const original = await read()
    try {
      await api.put("/api/v1/settings", { data: { ui: { default_view: "library" } } }) // a known start, whatever the demo seed chose
      await signIn(page)
      await page.addInitScript(() => window.localStorage.setItem("codex.view", "list"))
      await page.goto("/settings?tab=library")
      await hydrated(page)
      for (const [label, key] of [["Shelf", "shelf"], ["List", "list"], ["Library", "library"]] as const) {
        await card(page, label).click()
        await expect(radio(page, label)).toBeChecked()
        await expect(page.getByText(`Default view: ${label} saved`).last()).toBeVisible()
        await expect.poll(read).toBe(key)
        await expect.poll(() => page.evaluate(() => window.localStorage.getItem("codex.view"))).toBe(key)
      }
      await card(page, "Shelf").click()
      await expect.poll(read).toBe("shelf")
      await page.getByRole("banner").getByRole("link", { name: "Collection" }).first().click()
      await expect(shownView(page)).toHaveAttribute("data-collection-view", "shelf")
      await expect(bookTargets(page, "Shelf").first()).toBeVisible()
    } finally {
      await api.put("/api/v1/settings", { data: { ui: { default_view: original } } })
      await api.dispose()
    }
  })

  test("a brand-new visitor (not signed in, nothing remembered) gets the account's default, already in the server HTML", async ({ browser }) => {
    await withAccountDefault("list", async () => {
      const context = await browser.newContext({ baseURL: LIVE.a })
      try {
        const html = await (await context.request.get("/")).text()
        expect(html).toContain('data-collection-view="list"')
        const page = await context.newPage()
        await page.goto("/")
        await hydrated(page)
        await expect(shownView(page)).toHaveAttribute("data-collection-view", "list")
        await expect(switcher(page).getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true")
        await expect(bookTargets(page, "List").first()).toBeVisible()
      } finally {
        await context.close()
      }
    })
  })

  test("a view remembered on the device beats the account default", async ({ page }) => {
    await withAccountDefault("list", async () => {
      await page.addInitScript(() => window.localStorage.setItem("codex.view", "library"))
      await page.goto("/")
      await hydrated(page)
      await expect(shownView(page)).toHaveAttribute("data-collection-view", "library")
    })
  })
})

test.describe("top-bar view switcher (real backend)", () => {
  test("switches List, Shelf and Library over the 64 demo books and keeps a filter", async ({ page }) => {
    await page.goto("/?sort=title")
    await hydrated(page)
    for (const view of ["List", "Shelf", "Library", "Shelf", "List"]) {
      await chooseView(page, view)
      await expect(page).toHaveURL(new RegExp(`view=${view.toLowerCase()}`))
      await expect(page).toHaveURL(/sort=title/)
      await expect(shownView(page)).toHaveAttribute("data-collection-view", view.toLowerCase())
      await expect(switcher(page).getByRole("button", { name: `${view} view` })).toHaveAttribute("aria-pressed", "true")
      await expect(bookTargets(page, view).first()).toBeVisible()
    }
  })

  test("works after a visit to another page and after opening and closing a preview", async ({ page }) => {
    await page.goto("/settings")
    await hydrated(page)
    await page.getByRole("banner").getByRole("link", { name: "Collection" }).first().click()
    await expect(switcher(page)).toBeVisible()
    await chooseView(page, "Library")
    await expect(bookTargets(page, "Library").first()).toBeVisible()
    await bookTargets(page, "Library").first().click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await chooseView(page, "List")
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "list")
    await expect(page).not.toHaveURL(/book=/)
  })
})
