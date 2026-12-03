import { mkdir, readFile, writeFile } from "node:fs/promises"
import { test, type Page } from "@playwright/test"
import { apiFor, countBooks, createBook, expect, hydrated, isPhone, LIVE, openLibraryB, removeBooksMatching, signIn, stamp, titles } from "./support"

/**
 * Import / export against TWO real libraries (A is the UI under test, B is an independent empty backend):
 * export from A, dry-run and import into B, and check that the counts and titles match.
 */

const uploadArchive = (page: Page, path: string) => page.getByLabel(/choose a \.codex file to import/i).setInputFiles(path)

async function downloadFrom(page: Page, click: () => Promise<void>, dir: string): Promise<{ path: string; name: string }> {
  const [download] = await Promise.all([page.waitForEvent("download"), click()])
  const path = `${dir}/${download.suggestedFilename()}`
  await download.saveAs(path)
  return { path, name: download.suggestedFilename() }
}

test.describe("visitors", () => {
  for (const route of ["/data", "/settings?tab=data", "/settings"]) {
    test(`${route} asks a visitor to sign in instead of showing the tools`, async ({ page }) => {
      await page.goto(route)
      await hydrated(page)
      await expect(page.getByRole("button", { name: /sign in/i }).first()).toBeVisible()
      await expect(page.getByRole("button", { name: /download \.codex|create token|save credentials/i })).toHaveCount(0)
    })
  }
})

test.describe("import and export (real backends)", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("exports a selection from A, previews without changing B, imports into B, and a second import is a no-op", async ({ page, browser }, info) => {
    const a = await apiFor(LIVE.a)
    const b = await apiFor(LIVE.b)
    const s = stamp()
    const names = [`E2E ${s} Alpha`, `E2E ${s} Beta`, `E2E ${s} Gamma`]
    const library = await browser.newContext({ baseURL: LIVE.b, acceptDownloads: true })
    try {
      for (const title of names) await createBook(a, title, { tags: ["e2e-roundtrip"] })

      // --- export from A: pick the three books through the search picker ---
      await page.goto("/settings?tab=data&section=export&scope=selection")
      await hydrated(page)
      await page.getByRole("searchbox", { name: "Search books to export" }).fill(`E2E ${s}`)
      await expect(page.getByRole("button", { name: /add all 3 matches/i })).toBeEnabled()
      await page.getByRole("button", { name: /add all 3 matches/i }).click()
      await expect(page.getByText("3 books chosen")).toBeVisible()
      await expect(page.getByText(/3 books, about/)).toBeVisible()
      const file = await downloadFrom(page, () => page.getByRole("button", { name: /download \.codex/i }).click(), info.outputDir)
      expect(file.name).toMatch(/\.codex$/)
      await expect(page.getByText(/export saved as/i)).toBeVisible()
      await expect(page.getByText(/3 books, 0 covers/i)).toBeVisible()
      expect((await readFile(file.path)).subarray(0, 2).toString()).toBe("PK")

      // --- import into B: the dry run changes nothing ---
      const bPage = await library.newPage()
      await signIn(bPage)
      expect(await titles(b, `E2E ${s}`)).toHaveLength(0)
      await bPage.goto("/settings?tab=data&section=import")
      await hydrated(bPage)
      await uploadArchive(bPage, file.path)
      await expect(bPage.getByRole("button", { name: /import \d+ books?/i })).toHaveCount(0)
      await bPage.getByRole("button", { name: "Preview the import" }).click()
      await expect(bPage.getByText("This would add 3 books.")).toBeVisible()
      for (const title of names) await expect(bPage.getByRole("cell", { name: new RegExp(title) })).toBeVisible()
      expect(await titles(b, `E2E ${s}`)).toHaveLength(0)

      // --- confirm: the real import, then counts and titles match A ---
      await bPage.getByRole("button", { name: "Import 3 books" }).click()
      await expect(bPage.getByText(/imported 3 books/i)).toBeVisible()
      expect((await titles(b, `E2E ${s}`)).sort()).toEqual([...names].sort())
      const imported = (await (await b.get(`/api/v1/books?q=${encodeURIComponent(`E2E ${s}`)}&limit=10`)).json()) as { items: { tags: string[] }[] }
      expect(imported.items.every((x) => x.tags.includes("e2e-roundtrip"))).toBe(true)
      expect(await countBooks(b, `&q=${encodeURIComponent(`E2E ${s}`)}`)).toBe(await countBooks(a, `&q=${encodeURIComponent(`E2E ${s}`)}`))

      // --- importing the same file again is idempotent ---
      await bPage.getByRole("button", { name: /import another file/i }).click()
      await uploadArchive(bPage, file.path)
      await bPage.getByRole("button", { name: "Preview the import" }).click()
      await expect(bPage.getByText(/nothing new/i)).toBeVisible()
      await expect(bPage.getByRole("button", { name: "Nothing to import" })).toBeDisabled()
      expect(await titles(b, `E2E ${s}`)).toHaveLength(3)
    } finally {
      await removeBooksMatching(a, `E2E ${s}`)
      await removeBooksMatching(b, `E2E ${s}`)
      await library.close()
      await a.dispose()
      await b.dispose()
    }
  })

  test("a whole-collection backup from A restores into B with every title", async ({ page, browser }, info) => {
    const a = await apiFor(LIVE.a)
    const { context, page: bPage } = await openLibraryB(browser)
    const b = await apiFor(LIVE.b)
    try {
      await page.goto("/settings?tab=data&section=backup")
      await hydrated(page)
      await expect(page.getByText(/no export has been made from this browser yet|last export/i)).toBeVisible()
      await expect(page.getByText(/uv run python -m booklib\.transfer export backup\.codex/)).toBeVisible()
      const file = await downloadFrom(page, () => page.getByRole("button", { name: "Back up now" }).click(), info.outputDir)
      const total = await countBooks(a)
      await expect(page.getByText(new RegExp(`${total} books`))).toBeVisible()
      await expect(page.getByText(/last export:/i)).toBeVisible()

      await bPage.goto("/settings?tab=data&section=import")
      await hydrated(bPage)
      await uploadArchive(bPage, file.path)
      await bPage.getByRole("button", { name: "Preview the import" }).click()
      // B keeps its books between runs, so the preview is either "would add N" or "nothing new" (idempotent).
      await expect(bPage.getByText(/this would add|nothing new/i)).toBeVisible()
      const confirm = bPage.getByRole("button", { name: /^import \d+ books?$/i })
      if (await confirm.isVisible()) {
        await confirm.click()
        await expect(bPage.getByRole("button", { name: /import another file/i })).toBeVisible({ timeout: 90_000 })
      }

      const wanted = await (await a.get("/api/v1/books?limit=200")).json()
      const have = new Set(((await (await b.get("/api/v1/books?limit=200")).json()) as { items: { title: string }[] }).items.map((x) => x.title))
      const missing = (wanted as { items: { title: string }[] }).items.map((x) => x.title).filter((t) => !have.has(t))
      expect(missing).toEqual([])
    } finally {
      await context.close()
      await a.dispose()
      await b.dispose()
    }
  })

  test("imports a CSV from the template: preview first, then the books appear", async ({ page }, info) => {
    const a = await apiFor(LIVE.a)
    const s = stamp()
    try {
      await page.goto("/settings?tab=data&section=import&kind=csv")
      await hydrated(page)
      const template = await downloadFrom(page, () => page.getByRole("link", { name: /download the csv template/i }).click(), info.outputDir)
      const header = (await readFile(template.path, "utf8")).split("\n")[0].trim()
      expect(header).toContain("title")

      const csvPath = `${info.outputDir}/books-${s}.csv`
      const rows = [`E2E ${s} One`, `E2E ${s} Two`].map((t) => `"${t}","CSV Author","e2e-csv"`)
      await writeFile(csvPath, ["title,authors,tags", ...rows].join("\n"))
      await page.getByLabel(/choose a csv file to import/i).setInputFiles(csvPath)
      await page.getByRole("button", { name: "Preview the import" }).click()
      await expect(page.getByText("This would add 2 books.")).toBeVisible()
      expect(await titles(a, `E2E ${s}`)).toHaveLength(0)

      await page.getByRole("button", { name: "Import 2 books" }).click()
      await expect(page.getByText(/imported 2 books/i)).toBeVisible()
      expect((await titles(a, `E2E ${s}`)).sort()).toEqual([`E2E ${s} One`, `E2E ${s} Two`])
    } finally {
      await removeBooksMatching(a, `E2E ${s}`)
      await a.dispose()
    }
  })

  test("a file that is not an archive is explained, not imported", async ({ page }, info) => {
    await page.goto("/settings?tab=data&section=import")
    await hydrated(page)
    await mkdir(info.outputDir, { recursive: true })
    const junk = `${info.outputDir}/not-an-archive.codex`
    await writeFile(junk, "this is not a zip file")
    await uploadArchive(page, junk)
    await page.getByRole("button", { name: "Preview the import" }).click()
    await expect(page.getByText(/That did not work/)).toBeVisible()
    await expect(page.getByRole("button", { name: /^import \d+ books?$/i })).toHaveCount(0)
  })
})

test.describe("bulk actions on the collection (real backend)", () => {
  test.beforeEach(async ({ page }) => {
    await signIn(page)
  })

  test("tags, exports and deletes a selection (typed confirmation above ten)", async ({ page }) => {
    test.skip(isPhone(page), "phones select through the library toolbar; the list checkboxes are desktop and tablet")
    const a = await apiFor(LIVE.a)
    const s = stamp()
    try {
      for (let i = 1; i <= 11; i++) await createBook(a, `E2E ${s} Bulk ${String(i).padStart(2, "0")}`)
      const rows = page.locator("[data-list-row]")
      const all = page.getByRole("checkbox", { name: "Select all loaded books" })

      await page.goto(`/?view=list&q=${encodeURIComponent(`E2E ${s}`)}`)
      await hydrated(page)
      await expect(rows).toHaveCount(11)

      // tag all 11 (a finished edit clears the selection)
      await all.click()
      await expect(page.getByText("11 selected")).toBeVisible()
      await page.getByRole("button", { name: "Tag", exact: true }).click()
      await page.getByRole("dialog").getByLabel("Tags").fill("e2e-bulk, e2e-second")
      await page.getByRole("button", { name: "Add tags" }).click()
      await expect.poll(async () => countBooks(a, "&tag=e2e-bulk&tag=e2e-second")).toBeGreaterThanOrEqual(11)

      // export two of them: the hand-off lands on Settings → Import & export with exactly those books
      await expect(page.getByRole("region", { name: "Bulk actions" })).toBeHidden()
      await rows.nth(0).getByRole("checkbox").click()
      await rows.nth(1).getByRole("checkbox").click()
      await page.getByRole("region", { name: "Bulk actions" }).getByRole("button", { name: "Export" }).click()
      await expect(page).toHaveURL(/\/settings\?tab=data&section=export&scope=selection/)
      await expect(page.getByText("2 books chosen")).toBeVisible()
      await page.goBack()
      await hydrated(page)
      await expect(rows).toHaveCount(11)

      // delete all 11: needs the typed word
      await all.click()
      await page.getByRole("button", { name: "Delete", exact: true }).click()
      const confirm = page.getByRole("button", { name: "Delete 11" })
      await expect(confirm).toBeDisabled()
      await page.getByLabel(/to confirm/i).fill("DELETE")
      await confirm.click()
      await expect.poll(async () => (await titles(a, `E2E ${s}`)).length).toBe(0)
    } finally {
      await removeBooksMatching(a, `E2E ${s}`)
      await a.dispose()
    }
  })
})
