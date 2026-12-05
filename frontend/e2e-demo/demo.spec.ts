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

test("the main navigation marks the section it is in, though every address here ends in a slash", async ({ page }) => {
  await signIn(page)
  await page.goto("")
  await hydrated(page)
  // The top bar from md up, the bottom bar on phones: both are "Primary", one is shown.
  const nav = page.getByRole("navigation", { name: "Primary" }).locator("visible=true")
  for (const [name, path] of [["Wishlist", "wishlist/"], ["Analytics", "analytics/"], ["Collection", ""]] as const) {
    await nav.getByRole("link", { name, exact: true }).click()
    await expect(page).toHaveURL((url) => url.pathname.endsWith(`/${path}`))
    await expect(nav.locator("[aria-current=page]")).toHaveText(name)
  }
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

test("installs from its base path, and a picture shared to it lands on the chooser and becomes a new book's photo", async ({ page }) => {
  await signIn(page)
  const base = new URL(test.info().project.use.baseURL ?? "").pathname
  const href = await page.locator('head link[rel="manifest"]').evaluate((el) => (el as HTMLLinkElement).href)
  const manifest = await (await page.request.get(href)).json()
  // Its URLs are relative to the manifest, which lives below the base path, so they land there too.
  const at = (url: string) => new URL(url, href)
  expect(manifest.display).toBe("standalone")
  expect(at(manifest.start_url).pathname).toBe(base)
  for (const icon of manifest.icons) expect((await page.request.get(at(icon.src).href)).status(), icon.src).toBe(200)
  const action = at(manifest.share_target.action)
  expect(action.pathname).toBe(`${base}share-target`)

  // What Android does on "Share": a POST navigation of the picture to the share URL, which the demo's worker answers.
  await page.evaluate(async ({ action, field }) => {
    const canvas = Object.assign(document.createElement("canvas"), { width: 600, height: 900 })
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D
    ctx.fillStyle = "#1d2a4d"
    ctx.fillRect(0, 0, 600, 900)
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((b) => resolve(b as Blob), "image/jpeg", 0.9))
    const input = Object.assign(document.createElement("input"), { type: "file", name: field })
    const files = new DataTransfer()
    files.items.add(new File([blob], "scan.jpg", { type: "image/jpeg" }))
    input.files = files.files
    const form = Object.assign(document.createElement("form"), { action, method: "post", enctype: "multipart/form-data" })
    form.append(input)
    document.body.append(form)
    form.submit()
  }, { action: action.href, field: manifest.share_target.params.files[0].name })

  // The chooser, at the export's folder-style address (the demo's worker asks for the trailing slash).
  await expect(page).toHaveURL((url) => url.pathname === `${base}add/shared/` && url.searchParams.get("shared") === "1")
  const preview = page.getByTestId("shared-preview")
  await expect(preview).toBeVisible()
  await expect.poll(() => preview.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(600)
  // Both uses are offered, at the export's folder-style addresses.
  const toPhoto = page.getByRole("link", { name: "Add a book from this photo" })
  const hrefs = { photo: await toPhoto.getAttribute("href"), cover: await page.getByRole("link", { name: /^Use as the cover of / }).first().getAttribute("href") }
  expect(hrefs.photo).toBe(`${base}add/photo/?shared=1`)
  expect(hrefs.cover, String(hrefs.cover)).toMatch(/\/books\/[^/]+\/edit\/\?shared=1$/)

  // "Add a book from this photo": the photo flow takes the picture and reads it, through two soft navigations that keep it.
  await toPhoto.click()
  await expect(page).toHaveURL((url) => url.pathname === `${base}add/photo/` && url.searchParams.get("step") === "read")
  await expect(page.getByTestId("photo-preview")).toBeVisible()
  await expect(page.getByRole("heading", { name: "Photograph the cover" })).toHaveCount(0)
})
