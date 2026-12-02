import type { Page } from "@playwright/test"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
const switcher = (page: Page) => page.getByRole("group", { name: "Collection view" })
const chooseView = (page: Page, view: string) => switcher(page).getByRole("button", { name: `${view} view` }).click()
const shownView = (page: Page) => page.locator("[data-collection-view]").first()
const card = (page: Page, label: string) => page.getByRole("radiogroup", { name: "Default view" }).locator("label", { hasText: label })
const radio = (page: Page, label: string) => page.getByRole("radiogroup", { name: "Default view" }).getByRole("radio", { name: new RegExp(`^${label}`) })

/** The account's default view, set straight on the mock (the page's own route handler serves reads from it). */
function setAccountDefault(mock: { api: { handle: (r: never) => unknown } }, view: string) {
  mock.api.handle({ method: "PUT", pathname: "/api/v1/settings", search: new URLSearchParams(), body: { ui: { default_view: view } }, session: { authed: true } } as never)
}

test.describe("Settings > Library > Default view", () => {
  test("a card saves at once (no Save button), shows as selected, and switches this device too", async ({ page, mock }) => {
    mock.session.authed = true
    const puts: unknown[] = []
    page.on("request", (r) => {
      if (r.method() === "PUT" && r.url().endsWith("/api/v1/settings")) puts.push(r.postDataJSON())
    })
    await page.addInitScript(() => window.localStorage.setItem("codex.view", "list"))
    await page.goto("/settings?tab=library")
    await hydrated(page)
    await expect(radio(page, "Library")).toBeChecked()

    await card(page, "Shelf").click()
    await expect(radio(page, "Shelf")).toBeChecked()
    await expect(page.getByText("Default view: Shelf saved")).toBeVisible()
    await expect.poll(() => puts).toEqual([{ ui: { default_view: "shelf" } }])
    await expect(page.getByText("Unsaved changes")).toHaveCount(0)

    // The effect is visible right away: back on the collection this device now shows the Shelf, not the old remembered List.
    await page.getByRole("banner").getByRole("link", { name: "Collection" }).first().click()
    await expect(page).toHaveURL(/\/($|\?)/)
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "shelf")
    await expect(switcher(page).getByRole("button", { name: "Shelf view" })).toHaveAttribute("aria-pressed", "true")
  })

  test("each of the three cards works, one after the other", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/settings?tab=library")
    await hydrated(page)
    for (const [label, key] of [["List", "list"], ["Shelf", "shelf"], ["Library", "library"], ["List", "list"]] as const) {
      await card(page, label).click()
      await expect(radio(page, label)).toBeChecked()
      await expect(page.getByText(`Default view: ${label} saved`).last()).toBeVisible()
      await expect.poll(() => page.evaluate(() => window.localStorage.getItem("codex.view"))).toBe(key)
    }
    await page.reload()
    await hydrated(page)
    await expect(radio(page, "List")).toBeChecked() // persisted in the account, not just on screen
  })

  test("a failed save rolls the card back and says so", async ({ page, mock }) => {
    mock.session.authed = true
    await page.addInitScript(() => window.localStorage.setItem("codex.view", "list"))
    await page.goto("/settings?tab=library")
    await hydrated(page)
    await page.route("**/api/v1/settings", (route) =>
      route.request().method() === "PUT"
        ? route.fulfill({ status: 500, json: { error: { code: "boom", message: "The server fell over." } } })
        : route.fallback(),
    )
    await card(page, "Shelf").click()
    await expect(page.getByText("The server fell over.").first()).toBeVisible()
    await expect(radio(page, "Library")).toBeChecked()
    await expect(radio(page, "Shelf")).not.toBeChecked()
    expect(await page.evaluate(() => window.localStorage.getItem("codex.view"))).toBe("list") // this device is untouched
  })

  test("explains what the setting does in plain words", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/settings?tab=library")
    await hydrated(page)
    await expect(page.getByText("Opens this view on new devices. Your choice here also applies to this device now.")).toBeVisible()
  })
})

test.describe("which view the collection opens with", () => {
  test("a fresh device (no remembered choice) opens the account's default, signed in or not", async ({ page, mock }) => {
    setAccountDefault(mock, "list")
    await page.goto("/")
    await hydrated(page)
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "list")
    await expect(switcher(page).getByRole("button", { name: "List view" })).toHaveAttribute("aria-pressed", "true")
    expect(mock.session.authed).toBe(false)
  })

  test("a view remembered on this device wins over the account default", async ({ page, mock }) => {
    setAccountDefault(mock, "list")
    await page.addInitScript(() => window.localStorage.setItem("codex.view", "shelf"))
    await page.goto("/")
    await hydrated(page)
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "shelf")
  })

  test("?view= in the URL wins over everything", async ({ page, mock }) => {
    setAccountDefault(mock, "list")
    await page.addInitScript(() => window.localStorage.setItem("codex.view", "shelf"))
    await page.goto("/?view=library")
    await hydrated(page)
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "library")
  })
})

test.describe("top-bar view switcher", () => {
  test("switches List, Shelf and Library and keeps an active filter", async ({ page, mock }) => {
    void mock
    await page.goto("/?tag=classic")
    await hydrated(page)
    for (const view of ["List", "Shelf", "Library", "List"]) {
      await chooseView(page, view)
      await expect(page).toHaveURL(new RegExp(`view=${view.toLowerCase()}`))
      await expect(page).toHaveURL(/tag=classic/)
      await expect(shownView(page)).toHaveAttribute("data-collection-view", view.toLowerCase())
      await expect(switcher(page).getByRole("button", { name: `${view} view` })).toHaveAttribute("aria-pressed", "true")
    }
  })

  test("works right after arriving from another page, and the choice is remembered", async ({ page, mock }) => {
    void mock
    await page.goto("/settings")
    await hydrated(page)
    await page.getByRole("banner").getByRole("link", { name: "Collection" }).first().click()
    await expect(page).toHaveURL(/\/($|\?)/)
    await expect(switcher(page)).toBeVisible()
    await chooseView(page, "Shelf")
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "shelf")
    await page.reload()
    await hydrated(page)
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "shelf")
    await chooseView(page, "List")
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "list")
  })

  test("still works after a book preview was opened and closed", async ({ page, mock }) => {
    void mock
    await page.goto("/?view=library")
    await hydrated(page)
    await page.locator("[data-poster]").first().click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await chooseView(page, "Shelf")
    await expect(page).toHaveURL(/view=shelf/)
    await expect(page).not.toHaveURL(/book=/)
    await expect(shownView(page)).toHaveAttribute("data-collection-view", "shelf")
  })
})
