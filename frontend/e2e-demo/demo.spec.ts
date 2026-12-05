import { expect, test, type Page } from "@playwright/test"

/** The throwaway password shown in the demo's banner (src/demo/config.ts). The real library's password is not in this build. */
const PASSWORD = "demo"

/** Console errors from the app itself; the 404s of Next's payload prefetches on a static host are not app problems. */
function watchProblems(page: Page): string[] {
  const problems: string[] = []
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`))
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(`console: ${m.text()}`)
  })
  return problems
}

const books = (page: Page) => page.getByRole("list", { name: "Books" })

/** Server HTML is visible before React attaches; wait for the flag set by <Providers> before typing. */
const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

async function unlock(page: Page, password: string) {
  await page.goto("login/")
  await hydrated(page)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Unlock" }).click()
}

async function signIn(page: Page) {
  await unlock(page, PASSWORD)
  await expect(page).toHaveURL((url) => !url.pathname.endsWith("/login/"))
}

test("opens the library from nothing but static files, and says it is a demo", async ({ page }) => {
  const problems = watchProblems(page)
  await page.goto("")
  await expect(page.getByRole("complementary", { name: "About this demo" })).toContainText(PASSWORD)
  await expect(books(page).getByRole("listitem").first()).toBeVisible()
  await expect(page.getByText(/36 books/)).toBeVisible()
  expect(problems).toEqual([])
})

test("every API call is answered by the service worker, none leave the page", async ({ page }) => {
  const api: { url: string; fromServiceWorker: boolean }[] = []
  page.on("response", (res) => {
    if (res.url().includes("/api/v1/")) api.push({ url: res.url(), fromServiceWorker: res.fromServiceWorker() })
  })
  await page.goto("?view=library")
  await expect(books(page).getByRole("listitem").first()).toBeVisible()
  expect(api.length).toBeGreaterThan(0)
  expect(api.filter((r) => !r.fromServiceWorker)).toEqual([])
})

test("covers load", async ({ page }) => {
  await page.goto("?view=library")
  const cover = page.locator("img[src*='/api/v1/images/']").first()
  await expect(cover).toBeVisible()
  await expect.poll(() => cover.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
})

test("a wrong password is refused, the demo password signs in", async ({ page }) => {
  await unlock(page, "codex-dev-password")
  await expect(page.getByText("That password is not right.")).toBeVisible()
  await expect(page).toHaveURL(/\/login\/$/)
  await signIn(page)
  await page.goto("")
  await expect(page.getByRole("button", { name: "Owner menu" })).toBeVisible()
})

test("an edit survives the navigation it causes, and Start over takes it back", async ({ page }) => {
  const problems = watchProblems(page)
  await signIn(page)
  // The Edit link is a plain link, so this is a full page load: the session and the library must come back from this tab's log.
  await page.goto("books/b01/edit/")
  await hydrated(page)
  const title = page.getByRole("textbox", { name: /^Title/ })
  await expect(title).toHaveValue("Dune")
  await title.fill("Dune, as edited")
  await page.getByRole("button", { name: "Save changes" }).click()
  await expect(page).toHaveURL(/\/books\/b01\/?$/)
  await expect(page.getByRole("heading", { name: "Dune, as edited" }).first()).toBeVisible()
  await page.reload()
  await expect(page.getByRole("heading", { name: "Dune, as edited" }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Owner menu" })).toBeVisible()
  await page.getByRole("button", { name: "Start over" }).click()
  await expect(page).toHaveURL((url) => url.pathname.endsWith("/") && !url.pathname.includes("/books/"))
  await page.goto("books/b01/")
  await expect(page.getByRole("heading", { name: "Dune", exact: true }).first()).toBeVisible()
  await expect(page.getByRole("button", { name: "Owner menu" })).toHaveCount(0)
  expect(problems).toEqual([])
})

test("another tab starts from the untouched library", async ({ page, context }) => {
  await signIn(page)
  await page.goto("books/b01/edit/")
  await hydrated(page)
  await page.getByRole("textbox", { name: /^Title/ }).fill("Only in the first tab")
  await page.getByRole("button", { name: "Save changes" }).click()
  await expect(page).toHaveURL(/\/books\/b01\/?$/)
  await expect(page.getByRole("heading", { name: "Only in the first tab" }).first()).toBeVisible()
  const other = await context.newPage()
  await other.goto("books/b01/")
  await expect(other.getByRole("heading", { name: "Dune", exact: true }).first()).toBeVisible()
})

test("a book added by hand gets a page that exists", async ({ page }) => {
  await signIn(page)
  await page.goto("add/manual/")
  await hydrated(page)
  await page.getByRole("textbox", { name: /^Title/ }).fill("A book made in the demo")
  await page.getByRole("button", { name: "Add to library" }).click()
  await expect(page.getByTestId("done-step")).toBeVisible()
  await page.goto("books/new-1/")
  await expect(page.getByRole("heading", { name: "A book made in the demo" }).first()).toBeVisible()
})

/** A small PNG drawn in the page: the step change is under test here, not the reading of it. */
async function photoPng(page: Page): Promise<Buffer> {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 300
    canvas.height = 450
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
    ctx.fillStyle = "#1d2a4d"
    ctx.fillRect(0, 0, 300, 450)
    return canvas.toDataURL("image/png").split(",")[1]
  })
  return Buffer.from(base64, "base64")
}

test("a picked cover photo survives the step change to reading it", async ({ page }) => {
  // The photo lives only in memory, so the step change must be a soft navigation. With the trailing slash missing from the
  // router's URL, Next asked for `add/photo.txt`, which a static host does not have, and fell back to a full load.
  const payloads: string[] = []
  page.on("response", (res) => {
    if (res.url().includes("_rsc=") && res.status() === 404) payloads.push(res.url())
  })
  await signIn(page)
  await page.goto("add/photo/")
  await hydrated(page)
  await expect(page.getByRole("heading", { name: "Photograph the cover" })).toBeVisible()
  const png = await photoPng(page)
  await page.getByTestId("photo-upload-input").setInputFiles({ name: "cover.png", mimeType: "image/png", buffer: png })
  await expect(page).toHaveURL(/\/add\/photo\/\?step=read$/)
  await expect(page.getByTestId("photo-preview")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Photograph the cover" })).toHaveCount(0)
  expect(payloads).toEqual([])
})

test("the analytics dashboards render", async ({ page }) => {
  const problems = watchProblems(page)
  await page.goto("analytics/")
  await expect(page.getByRole("heading", { name: /overview|analytics/i }).first()).toBeVisible()
  await page.goto("analytics/reading/")
  await expect(page.locator("[data-widget], section, article").first()).toBeVisible()
  expect(problems).toEqual([])
})

test("the reader opens a book's digital copy, for the owner only", async ({ page }) => {
  await page.goto("books/b01/read/")
  await expect(page.getByText("No digital copy").first()).toBeVisible()
  await signIn(page)
  await page.goto("books/b01/read/")
  await expect(page.getByRole("button", { name: /close|back/i }).first().or(page.getByText(/page|loading/i).first())).toBeVisible()
  await expect(page.getByText(/could not be loaded|not available/i)).toHaveCount(0)
})
