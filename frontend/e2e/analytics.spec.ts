import type { Locator, Page } from "@playwright/test"
import { mockApi } from "./support/mock-api"
import { pickOption } from "./support/select"
import { expect, expectNoHorizontalScroll, test } from "./support/test"

/** Server HTML is visible before React attaches; wait for the flag set by <Providers> before interacting. */
const hydrated = async (page: Page) => {
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  // The app shell's own Suspense boundaries hydrate a little later; opening a modal before then marks the page inert under them.
  await page.waitForLoadState("networkidle")
}

const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 768
/** The 12-column free-form grid (drag and resize) starts at 1100px. */
const hasFreeGrid = (page: Page) => (page.viewportSize()?.width ?? 1280) >= 1100

/** The left rail replaces the tab strip from `lg` (1024px). */
const hasRail = (page: Page) => (page.viewportSize()?.width ?? 1280) >= 1024

/** Next keeps the previous route mounted but hidden, so only count what is on screen. */
const widgets = (page: Page) => page.locator("[data-widget]:visible")

/** The dashboards the mock serves, straight from the (intercepted) API. */
async function dashboardList(page: Page) {
  return page.evaluate(async () => {
    const res = await fetch("/api/v1/dashboards")
    return (await res.json()) as { id: string; slug: string | null; name: string; widgets: { id: string; title: string; layout: { x: number; y: number; w: number; h: number } }[] }[]
  })
}

/** Grid placement of a widget as the page renders it (CSS variables on the cell). */
async function cellLayout(cell: Locator) {
  return cell.evaluate((el) => {
    const v = (n: string) => Number.parseInt((el as HTMLElement).style.getPropertyValue(n), 10)
    return { x: v("--x") - 1, y: v("--y") - 1, w: v("--w"), h: v("--h") }
  })
}

/** Centre of an element in viewport pixels. */
async function centre(locator: Locator) {
  const box = await locator.boundingBox()
  expect(box, "element is on screen").toBeTruthy()
  return { x: (box?.x ?? 0) + (box?.width ?? 0) / 2, y: (box?.y ?? 0) + (box?.height ?? 0) / 2 }
}

/** Presses on `from` and drags by whole grid columns, moving in a few steps like a hand does. */
async function dragBy(page: Page, from: Locator, columns: number, rows = 0) {
  const grid = await page.locator(".a-grid").boundingBox()
  const col = ((grid?.width ?? 1200) + 16) / 12
  const { x, y } = await centre(from)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + col * 0.6, y, { steps: 4 })
  await page.mouse.move(x + col * columns, y + rows * 72, { steps: 8 })
  await page.mouse.up()
}

/** Wide screens: drag by the handle (four columns right), then resize from the corner (two columns wider). */
async function dragAndResize(page: Page, cell: Locator, title: string) {
  await cell.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await dragBy(page, cell.getByRole("button", { name: new RegExp(`^Move ${title}`) }), 4, 0)
  await dragBy(page, cell.locator("span[title^='Drag to resize']"), 2)
}

/** Touch layouts: the layout menu moves and resizes in steps. */
async function stepLayout(page: Page, cell: Locator, title: string) {
  const menu = cell.getByRole("button", { name: new RegExp(`^${title}: layout`) })
  await menu.click()
  await page.getByRole("menuitem", { name: "Wider" }).click()
  await menu.click()
  await page.getByRole("menuitem", { name: "Move earlier" }).click()
}

const SEEDS = [
  { slug: "overview", heading: "Overview" },
  { slug: "reading", heading: "Reading" },
  { slug: "collecting", heading: "Collecting & Value" },
  { slug: "authors", heading: "Authors & Series" },
]

test.describe("dashboards", () => {
  for (const seed of SEEDS) {
    test(`opens ${seed.slug} with its widgets, no console errors, no horizontal scroll`, async ({ page, mock, problems }) => {
      mock.session.authed = true // the owner: a visitor gets a note instead of the widgets built from private details
      await page.goto(`/analytics/${seed.slug}`)
      await expect(page.getByRole("heading", { level: 1, name: seed.heading })).toBeVisible()
      await expect(widgets(page).first()).toBeVisible()
      // Every widget settles into data, an empty state or an explicit error: never a skeleton forever.
      await expect(page.locator('section[data-state="loading"]')).toHaveCount(0, { timeout: 20_000 })
      await expect(page.locator('section[data-state="error"]')).toHaveCount(0)
      await expectNoHorizontalScroll(page)
      expect(problems).toEqual([])
    })
  }

  test("a visitor sees a note, not a failure, where a widget is built from the owner's private details", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/analytics/collecting")
    await expect(page.getByRole("heading", { level: 1, name: "Collecting & Value" })).toBeVisible()
    await expect(page.locator('section[data-state="loading"]')).toHaveCount(0, { timeout: 20_000 })
    await expect(page.getByText("Only the owner sees this").first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0)
    await expectNoHorizontalScroll(page)
    expect(problems).toEqual([])
  })

  test("opens Library Health as a dashboard and as the health page", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    await expect(widgets(page).first()).toBeVisible()
    await page.waitForLoadState("networkidle")
    const health = (await dashboardList(page)).find((d) => d.slug === "health")
    expect(health, "seed Library Health dashboard").toBeTruthy()
    await page.goto(`/analytics/${health?.id}`)
    await expect(page.getByRole("heading", { level: 1, name: "Library Health" })).toBeVisible()
    await expect(page.locator('section[data-state="loading"]')).toHaveCount(0, { timeout: 20_000 })
    expect(problems).toEqual([])
  })

  test("/analytics shows the default dashboard", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics")
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible()
    await expect(widgets(page).first()).toBeVisible()
  })
})

test.describe("filters, cross-filtering and drill-down", () => {
  test("a global rule filters the dashboard, shows as a chip and lives in the URL", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    await expect(widgets(page).first()).toBeVisible()
    await page.getByRole("button", { name: /^Filters/ }).click()
    await page.getByRole("button", { name: "Add rule" }).click()
    const value = page.getByRole("dialog").getByLabel("Category: add value")
    await expect(value).toBeVisible()
    await value.fill("Fiction")
    await value.press("Enter")
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await expect(page).toHaveURL(/[?&]f=/)
    await expect(page.getByRole("list", { name: "Active filters" })).toContainText("Fiction")
    await page.getByRole("button", { name: /Remove filter/ }).first().click()
    await expect(page).not.toHaveURL(/[?&]f=/)
    expect(problems).toEqual([])
  })

  test("the date range preset and the compare toggle write to the URL", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    await page.getByRole("button", { name: /^Date range/ }).click()
    await page.getByRole("button", { name: /Last 90 days/ }).click()
    await expect(page).toHaveURL(/[?&]range=last_90d/)
  })

  test("clicking a bar cross-filters the other widgets; the chip removes it", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    const chart = page.locator("section", { has: page.getByRole("heading", { name: "Top categories" }) })
    const mark = chart.locator("[data-mark]").first()
    await expect(mark).toBeVisible()
    // Bars animate in and the chart can re-render as data lands, so a click may miss: retry the whole gesture.
    await expect(async () => {
      await mark.click({ modifiers: ["Shift"], timeout: 3000 })
      await page.getByRole("menuitem", { name: /Filter dashboard to this/ }).click({ timeout: 3000 })
    }).toPass({ timeout: 20000 })
    await expect(page).toHaveURL(/[?&]x=/)
    await expect(page.getByRole("list", { name: "Active filters" })).toBeVisible()
    await page.getByRole("button", { name: /Remove filter/ }).first().click()
    await expect(page).not.toHaveURL(/[?&]x=/)
  })

  test("a KPI opens the drill-down sheet with the books behind it", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    await page.getByRole("button", { name: /Books in the library: .*Show the books/ }).click()
    const sheet = page.getByRole("dialog")
    await expect(sheet.getByRole("list", { name: "Books" }).getByRole("listitem").first()).toBeVisible()
    await expect(sheet.getByText(/\d+ books?/).first()).toBeVisible()
    await expect(sheet.getByRole("link", { name: /Open in collection/ })).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(sheet).toBeHidden()
    expect(problems).toEqual([])
  })

  test("a chart can be viewed as a table", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    const chart = page.locator("section", { has: page.getByRole("heading", { name: "Top categories" }) })
    await chart.getByRole("button", { name: "View as table" }).click()
    await expect(chart.getByRole("table")).toBeVisible()
  })
})

test.describe("explorer", () => {
  test("asks a question, switches the chart and saves it to a dashboard", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/analytics/explore")
    await hydrated(page)
    await expect(page.getByRole("heading", { level: 1, name: "Explorer" })).toBeVisible()
    if (!hasFreeGrid(page) && (page.viewportSize()?.width ?? 0) < 1280) await page.getByRole("button", { name: "Builder" }).click()
    const builder = page.getByRole("complementary", { name: "Query builder" }).or(page.getByRole("dialog", { name: /Query builder/ }))
    await pickOption(page, builder.getByRole("combobox", { name: "Group by", exact: true }), "Language")
    await expect(page).toHaveURL(/[?&]g=language/)
    if (isPhone(page) || (page.viewportSize()?.width ?? 0) < 1280) await page.keyboard.press("Escape")

    await expect(page.getByRole("region", { name: "Results" }).locator("[data-mark]").first()).toBeVisible()
    await page.getByRole("button", { name: "Donut" }).click()
    await expect(page).toHaveURL(/[?&]t=donut/)
    await page.getByRole("tab", { name: "Query" }).click()
    await expect(page.getByText(/"dimensions"/)).toBeVisible()
    await page.getByRole("tab", { name: "Chart" }).click()

    await page.getByRole("button", { name: /Save to dashboard/ }).click()
    await page.getByLabel("Widget title").fill("Books by language (e2e)")
    await page.getByRole("button", { name: "Save widget" }).click()
    await expect(page.getByText(/Saved to/)).toBeVisible()

    const overview = (await dashboardList(page)).find((d) => d.slug === "overview")
    expect(overview?.widgets.map((w) => w.title)).toContain("Books by language (e2e)")
    expect(problems).toEqual([])
  })

  test("the command palette turns 'analytics: pages by decade' into an exploration", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    // Data on screen means the shell's Suspense boundaries have hydrated too; a modal opened earlier would mismatch them.
    await expect(widgets(page).first()).toBeVisible()
    await page.waitForLoadState("networkidle")
    await page.keyboard.press("Control+k")
    const palette = page.getByRole("dialog")
    await palette.getByRole("combobox").fill("analytics: pages by decade")
    await palette.getByRole("option", { name: /Pages by Published decade/ }).click()
    await expect(page).toHaveURL(/\/analytics\/explore\?.*g=published_decade/)
    await expect(page.getByRole("heading", { level: 1, name: "Explorer" })).toBeVisible()
    expect(problems).toEqual([])
  })

  test("signed out, saving is disabled", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/explore")
    await hydrated(page)
    await expect(page.getByRole("button", { name: /Save to dashboard/ })).toBeDisabled()
  })
})

test.describe("edit mode", () => {
  test("only the owner sees the edit switch", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    await expect(widgets(page).first()).toBeVisible()
    await expect(page.getByRole("button", { name: "Edit dashboard" })).toHaveCount(0)
  })

  test("moving and resizing a widget persists across a reload", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/analytics/overview")
    await hydrated(page)
    await expect(widgets(page).first()).toBeVisible()
    await page.getByRole("button", { name: "Edit dashboard" }).click()
    await expect(page.getByRole("toolbar", { name: "Edit dashboard" })).toBeVisible()

    const target = "Top categories"
    const cell = () => page.locator("[data-widget]:visible", { has: page.getByRole("heading", { name: target }) })
    const before = await cellLayout(cell())

    if (hasFreeGrid(page)) await dragAndResize(page, cell(), target)
    else await stepLayout(page, cell(), target)

    await expect(page.getByText("All changes saved")).toBeVisible({ timeout: 10_000 })
    const after = await cellLayout(cell())
    expect(after).not.toEqual(before)

    // The server has it, and a fresh page load shows it.
    const stored = (await dashboardList(page)).find((d) => d.slug === "overview")?.widgets.find((w) => w.title === target)?.layout
    expect(stored).toEqual(after)
    await page.reload()
    await hydrated(page)
    await expect(widgets(page).first()).toBeVisible()
    expect(await cellLayout(cell())).toEqual(after)
    expect(problems).toEqual([])
  })

  test("adds a widget from the gallery, undoes it, and deletes one with an undo toast", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/analytics/reading")
    await hydrated(page)
    await expect(widgets(page).first()).toBeVisible()
    await page.getByRole("button", { name: "Edit dashboard" }).click()
    // The edit canvas is a lazy chunk: wait for its controls before counting.
    await expect(page.getByRole("button", { name: /: layout and more$/ }).first()).toBeVisible()
    const count = await widgets(page).count()

    await page.getByRole("button", { name: "Add widget" }).click()
    await page.getByRole("button", { name: /^Text/ }).click()
    await expect(page.getByRole("dialog", { name: /Configure widget/ })).toBeVisible()
    await page.getByLabel("Title", { exact: true }).fill("Notes (e2e)")
    await page.getByRole("button", { name: "Apply" }).click()
    await expect(widgets(page)).toHaveCount(count + 1)
    await expect(page.getByRole("heading", { name: "Notes (e2e)" })).toBeVisible()

    await page.getByRole("button", { name: "Undo (Ctrl+Z)" }).click()
    await page.getByRole("button", { name: "Undo (Ctrl+Z)" }).click()
    await expect(widgets(page)).toHaveCount(count)
    await page.getByRole("button", { name: "Redo (Ctrl+Shift+Z)" }).click()
    await page.getByRole("button", { name: "Redo (Ctrl+Shift+Z)" }).click()
    await expect(page.getByRole("heading", { name: "Notes (e2e)" })).toBeVisible()
    await expect(widgets(page)).toHaveCount(count + 1)

    await page.getByRole("button", { name: /^Notes \(e2e\): layout/ }).click()
    await page.getByRole("menuitem", { name: "Delete" }).click()
    await expect(widgets(page)).toHaveCount(count)
    await page.getByRole("button", { name: "Undo", exact: true }).first().click()
    await expect(widgets(page)).toHaveCount(count + 1)
    await page.getByRole("button", { name: "Done", exact: true }).click()
    await expect(page.getByRole("button", { name: "Edit dashboard" })).toBeVisible()
  })

  test("creates a dashboard from a template, reorders it, then deletes it", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/analytics/overview")
    await hydrated(page)
    const openManage = async () => {
      if (!hasRail(page)) await page.getByRole("tab", { name: "Dashboards" }).click()
      await page.getByRole("button", { name: "Manage dashboards" }).click()
    }
    await openManage()
    await page.getByLabel("Name", { exact: true }).fill("Reading corner (e2e)")
    await page.getByLabel(/Reading habits/).check()
    await page.getByRole("button", { name: "Create dashboard" }).click()
    await expect(page.getByRole("heading", { level: 1, name: "Reading corner (e2e)" })).toBeVisible()
    await expect(widgets(page)).toHaveCount(6)
    const created = (await dashboardList(page)).find((d) => d.name === "Reading corner (e2e)")
    expect(created?.widgets).toHaveLength(6)

    await openManage()
    await page.getByRole("button", { name: "Move Reading corner (e2e) up" }).click()
    await expect.poll(async () => (await dashboardList(page)).map((d) => d.name).indexOf("Reading corner (e2e)")).toBeLessThan((await dashboardList(page)).length - 1)

    await page.getByRole("button", { name: "Delete Reading corner (e2e)" }).click()
    await page.getByRole("button", { name: "Delete dashboard" }).click()
    await expect.poll(async () => (await dashboardList(page)).some((d) => d.name === "Reading corner (e2e)")).toBe(false)
    await expect(page).toHaveURL(/\/analytics$/)
    expect(problems).toEqual([])
  })
})

test.describe("library health, insights, goals", () => {
  test("the health page lists the failing checks and links to the books to fix", async ({ page, mock, problems }) => {
    void mock
    await page.goto("/analytics/health")
    await expect(page.getByRole("heading", { level: 1, name: "Library health" })).toBeVisible()
    await expect(page.getByRole("figure", { name: /Library health score \d+ out of 100/ })).toBeVisible()
    const fix = page.getByRole("button", { name: /^Fix these \d+ books?/ }).first()
    await expect(fix).toBeVisible()
    await fix.click()
    const sheet = page.getByRole("dialog")
    const books = sheet.getByRole("list", { name: "Books" }).getByRole("listitem")
    await expect(books.first()).toBeVisible()
    await expect(books.first().getByRole("link")).toHaveAttribute("href", /^\/books\//)
    expect(problems).toEqual([])
  })

  test("insights filter by kind", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/insights")
    const kinds = page.getByRole("group", { name: "Filter by kind" })
    await expect(kinds).toBeVisible()
    const all = await page.getByRole("list", { name: "Insights" }).getByRole("listitem").count()
    await kinds.getByRole("button").nth(1).click()
    await expect(page).toHaveURL(/[?&]kind=/)
    expect(await page.getByRole("list", { name: "Insights" }).getByRole("listitem").count()).toBeLessThan(all)
  })

  test("goals show rings; the owner can change a target", async ({ page, mock, problems }) => {
    mock.session.authed = true
    await page.goto("/analytics/goals")
    await expect(page.getByRole("heading", { level: 1, name: "Goals" })).toBeVisible()
    await expect(page.getByRole("article").first()).toBeVisible()
    await page.getByRole("button", { name: "Edit goals" }).click()
    await page.getByRole("textbox", { name: /^Books to read/ }).fill("30")
    await page.getByRole("button", { name: "Save goals" }).click()
    await expect(page.getByText("Goals saved")).toBeVisible()
    await expect(page.getByRole("article", { name: /Books to read/ })).toContainText("of 30")
    expect(problems).toEqual([])
  })
})

test.describe("currency and locale", () => {
  const settings = [
    { name: "the default, euros", currency: undefined, locale: undefined, value: /^Collection value: €/ },
    { name: "US dollars", currency: "USD", locale: "en-US", value: /^Collection value: \$/ },
  ]
  for (const { name, currency, locale, value } of settings) {
    test(`a money figure uses the owner's setting: ${name}`, async ({ page }) => {
      await mockApi(page, { authed: true, settings: { currency, locale } })
      await page.goto("/analytics/overview")
      await hydrated(page)
      await expect(page.getByLabel(value)).toBeVisible()
    })
  }
})

test.describe("layout", () => {
  test("navigation adapts: rail on wide screens, tabs and a sheet on phones and tablets", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/overview")
    await hydrated(page)
    const rail = page.getByRole("navigation", { name: "Analytics" })
    if (hasRail(page)) {
      await expect(rail.getByRole("link", { name: "Reading" })).toBeVisible()
    } else {
      await expect(rail).toBeHidden()
      await expect(page.getByRole("tab", { name: "Explorer" })).toBeVisible()
    }
    await expectNoHorizontalScroll(page)
  })

  test("the grid reflows without horizontal scroll", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/reading")
    await expect(widgets(page).first()).toBeVisible()
    await expect(page.locator('section[data-state="loading"]')).toHaveCount(0, { timeout: 20_000 })
    await expectNoHorizontalScroll(page)
    const widths = await widgets(page).evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)))
    const viewport = page.viewportSize()?.width ?? 1280
    for (const w of widths) expect(w).toBeLessThanOrEqual(viewport)
  })
})
