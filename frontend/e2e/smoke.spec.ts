import type { Page } from "@playwright/test"
import { expect, expectNoHorizontalScroll, test } from "./support/test"

const BOOKS = 12

/** Server HTML is visible before React attaches; wait for the flag set by <Providers> before interacting. */
const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** The bottom nav and FAB exist below the md breakpoint (768px). */
const isPhoneWidth = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768

test.describe("security headers", () => {
  test("every page carries a Content-Security-Policy that keeps scripts and connections to this site", async ({ page, mock }) => {
    void mock
    const response = await page.goto("/")
    const policy = response?.headers()["content-security-policy"] ?? ""
    expect(policy).toContain("default-src 'self'")
    expect(policy).toMatch(/connect-src 'self' blob: data:(;|$)/)
    expect(policy).toContain("object-src 'none'")
    expect(policy).toContain("frame-ancestors 'self'")
    expect(policy).not.toMatch(/script-src[^;]*https?:/)
  })
})

test.describe("collection", () => {
  test("renders the library, with no console errors and no horizontal scroll", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/")
    await expect(page.getByRole("heading", { name: "The collection" })).toBeVisible()
    // Views are virtualised: a phone only mounts the covers near the viewport, so not all BOOKS.
    const items = page.getByRole("list", { name: "Books" }).getByRole("listitem")
    await expect(items.first()).toBeVisible()
    expect(await items.count()).toBeLessThanOrEqual(BOOKS)
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("search writes ?q= and narrows the list", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    // Real keystrokes: WebKit's synthetic `fill` on type=search never reaches React's onChange.
    await page.getByRole("searchbox", { name: "Search the collection" }).pressSequentially("dune")
    await expect(page).toHaveURL(/[?&]q=dune/)
    const items = page.getByRole("list", { name: "Books" }).getByRole("listitem")
    await expect(items).not.toHaveCount(BOOKS)
    await expect(items.first()).toContainText(/dune/i)
  })

  test("view comes from the URL and survives a reload", async ({ page, mock }) => {
    void mock
    await page.goto("/?view=list")
    // A table from 768px up; below that, a list of cards.
    const list = page.getByRole("table").or(page.getByRole("list", { name: "Books" }))
    await expect(list).toBeVisible()
    await page.reload()
    await expect(list).toBeVisible()
  })

  test("clicking a book opens the preview at /?book= and Escape closes it", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    await page.getByRole("list", { name: "Books" }).getByRole("button").first().click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()
    await expect(page).toHaveURL(/[?&]book=/)
    await expect(dialog.locator("h2:not(.sr-only)")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(dialog).toBeHidden()
    await expect(page).not.toHaveURL(/[?&]book=/)
  })

  test("a shared preview link opens the dialog on first load", async ({ page, mock }) => {
    const id = mock.api.books[0].id
    await page.goto(`/?book=${id}`)
    await expect(page.getByRole("dialog")).toBeVisible()
  })
})

test.describe("auth", () => {
  test("signs in through the dialog and shows owner-only controls", async ({ page, mock }) => {
    await page.goto("/")
    await hydrated(page)
    await expect(page.getByRole("link", { name: /add book/i })).toHaveCount(0)
    await page.getByRole("button", { name: "Sign in" }).first().click()
    const dialog = page.getByRole("dialog", { name: "Sign in" })
    await dialog.getByLabel("Password", { exact: true }).fill("wrong-password")
    await dialog.getByRole("button", { name: "Unlock" }).click()
    await expect(dialog.getByRole("alert")).toBeVisible()
    await dialog.getByLabel("Password", { exact: true }).fill("codex")
    await dialog.getByRole("button", { name: "Unlock" }).click()
    await expect(dialog).toBeHidden()
    expect(mock.session.authed).toBe(true)
    await expect(page.getByRole("button", { name: "Owner menu" })).toBeVisible()
    if (isPhoneWidth(page)) await expect(page.getByRole("button", { name: "Add a book" })).toBeVisible()
  })

  test("the add flow is gated for visitors", async ({ page, mock }) => {
    void mock
    await page.goto("/add")
    await expect(page.getByRole("heading", { name: /sign in|owner|unlock/i }).first()).toBeVisible()
  })

  test("the FAB appears on phones once signed in", async ({ page, mock }) => {
    test.skip(!isPhoneWidth(page), "the FAB is below the md breakpoint only")
    mock.session.authed = true
    await page.goto("/")
    await hydrated(page)
    await page.getByRole("button", { name: "Add a book" }).click()
    await expect(page.getByRole("button", { name: /scan a barcode/i })).toBeVisible()
  })
})

test.describe("shell", () => {
  test("navigates with the primary navigation", async ({ page, mock, isMobile }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    const nav = page.getByRole("navigation", { name: "Primary" }).filter({ visible: true })
    await nav.getByRole("link", { name: "Analytics" }).click()
    await expect(page).toHaveURL(/\/analytics$/)
    await expect(page.getByRole("heading", { level: 1 })).toContainText(/overview/i)
    void isMobile
  })

  test("the bottom navigation shares the full width between its links", async ({ page, mock }) => {
    void mock
    test.skip(!isPhoneWidth(page), "the bottom navigation only exists below 768px")
    await page.goto("/")
    await hydrated(page)
    const nav = page.getByRole("navigation", { name: "Primary" }).filter({ visible: true })
    const links = await nav.getByRole("link").all()
    expect(links.length).toBeGreaterThan(1)
    const boxes = await Promise.all(links.map((link) => link.boundingBox()))
    const viewport = page.viewportSize()?.width ?? 0
    const widths = boxes.map((box) => box?.width ?? 0)
    // the old `grid-cols-4` with three links left a dead quarter on the right
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1)
    expect(widths.reduce((sum, w) => sum + w, 0)).toBeGreaterThan(Math.min(viewport, 448) - 2)
  })

  test("/stats redirects to /analytics", async ({ page, mock }) => {
    void mock
    await page.goto("/stats")
    await expect(page).toHaveURL(/\/analytics$/)
  })

  test("unknown routes show the 404 page", async ({ page, mock }) => {
    void mock
    const res = await page.goto("/no-such-page")
    expect(res?.status()).toBe(404)
    await expect(page.getByRole("heading", { level: 1, name: "This page is not on our shelves" })).toBeVisible()
  })

  test("the theme toggle cycles light, dark, system", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    const html = page.locator("html")
    const toggle = page.getByRole("button", { name: /^Theme:/ })
    // The header sits in its own Suspense boundary and can hydrate a beat after <html data-hydrated>,
    // so a very early click may be lost: keep clicking until the state machine reaches dark.
    await expect(async () => {
      await toggle.click()
      await expect(toggle).toHaveAccessibleName(/^Theme: Reading room/, { timeout: 1_000 })
    }).toPass({ timeout: 20_000, intervals: [0, 500, 1_000] })
    await expect(html).toHaveClass(/(^|\s)dark(\s|$)/)
    await toggle.click() // dark -> system
    await expect(toggle).toHaveAccessibleName(/^Theme: Follow system/)
  })

  test("Ctrl+K opens the command palette", async ({ page, mock, isMobile }) => {
    test.skip(isMobile, "keyboard shortcut")
    void mock
    await page.goto("/")
    await hydrated(page)
    await page.keyboard.press("Control+k")
    await expect(page.getByRole("dialog")).toBeVisible()
    await expect(page.getByPlaceholder(/search books/i)).toBeFocused()
  })

  test("every page keeps within the viewport", async ({ page, mock }) => {
    void mock
    for (const path of ["/", "/analytics", "/settings?tab=data", "/settings", "/login"]) {
      await page.goto(path)
      await expectNoHorizontalScroll(page)
    }
  })
})
