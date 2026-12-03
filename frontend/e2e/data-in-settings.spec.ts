import { expect, test } from "./support/test"

/** Import, export and backup live in Settings; the old /data address keeps working. */
test.describe("import & export inside Settings", () => {
  test.beforeEach(({ mock }) => {
    mock.session.authed = true
  })

  test("the primary navigation has no Data entry any more", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    const nav = page.getByRole("navigation", { name: "Primary" }).filter({ visible: true })
    await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible()
    await expect(nav.getByRole("link", { name: "Data" })).toHaveCount(0)
  })

  test("Settings has an Import & export section with export, import and backup", async ({ page }) => {
    await page.goto("/settings?tab=data")
    await expect(page.getByText("A .codex file is a single archive", { exact: false })).toBeVisible()
    await page.getByRole("tab", { name: "Import", exact: true }).click()
    await expect(page).toHaveURL(/tab=data&section=import|section=import&tab=data/)
    await page.getByRole("tab", { name: "Backup", exact: true }).click()
    await expect(page).toHaveURL(/section=backup/)
  })

  for (const [from, to] of [
    ["/data", /\/settings\?tab=data$/],
    ["/data?tab=import", /\/settings\?tab=data&section=import$/],
    ["/data?tab=backup", /\/settings\?tab=data&section=backup$/],
    ["/data?tab=export&scope=selection", /\/settings\?(?=.*tab=data)(?=.*section=export)(?=.*scope=selection)/],
  ] as const) {
    test(`${from} redirects into Settings`, async ({ page }) => {
      await page.goto(from)
      await expect(page).toHaveURL(to)
    })
  }
})
