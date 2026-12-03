import type { Locator, Page } from "@playwright/test"
import { openAdd } from "./support/add"
import { listbox, openSelect, pickOption } from "./support/select"
import { expect, test } from "./support/test"

const hydrated = async (page: Page) => {
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  await page.waitForLoadState("networkidle")
}

const COMPARE = (page: Page) => page.getByRole("combobox", { name: "Compare to an earlier period" })
const openOverview = async (page: Page) => {
  await page.goto("/analytics/overview?range=last_90d")
  await hydrated(page)
  await expect(COMPARE(page)).toBeVisible()
}

/** Luminance 0..1 of a CSS rgb()/color() string. */
const luminance = (css: string) => {
  const [r = 0, g = 0, b = 0] = (css.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number)
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

const box = async (locator: Locator) => {
  const b = await locator.boundingBox()
  expect(b, "on screen").toBeTruthy()
  return b as NonNullable<typeof b>
}

test.describe("themed select: the analytics Compare picker", () => {
  test("opens an app-drawn listbox (never the browser's), with the current option checked", async ({ page, mock }) => {
    void mock
    await openOverview(page)
    await expect(page.locator("select")).toHaveCount(0)
    const trigger = COMPARE(page)
    await expect(trigger).toHaveText("Compare: as designed")
    const list = await openSelect(page, trigger)
    const options = list.getByRole("option")
    await expect(options).toHaveText(["Compare: as designed", "Compare: off", "vs previous period", "vs previous year"])
    await expect(options.nth(0)).toHaveAttribute("aria-selected", "true")
    await expect(options.nth(0).locator("svg")).toHaveCount(1)
    await expect(options.nth(1).locator("svg")).toHaveCount(0)

    const popup = page.locator("[data-slot=select-content]")
    const style = await popup.evaluate((el) => {
      const s = getComputedStyle(el)
      return { border: s.borderTopWidth, radius: parseFloat(s.borderTopLeftRadius), shadow: s.boxShadow !== "none" }
    })
    expect(style).toEqual({ border: "1px", radius: expect.any(Number), shadow: true })
    expect(style.radius).toBeLessThanOrEqual(2)
    // The popover is at least as wide as its trigger and hangs below it, like the "..." menus.
    const [t, p] = [await box(trigger), await box(popup)]
    expect(p.width).toBeGreaterThanOrEqual(t.width - 1)
    expect(p.y).toBeGreaterThanOrEqual(t.y + t.height)
  })

  test("picking an option changes the value, the URL and the trigger", async ({ page, mock }) => {
    void mock
    await openOverview(page)
    await pickOption(page, COMPARE(page), "vs previous period")
    await expect(COMPARE(page)).toHaveText("vs previous period")
    await expect(page).toHaveURL(/cmp=previous_period/)
    await expect(COMPARE(page)).toBeFocused()
  })

  test("works from the keyboard: arrows, Home, End, Enter, Escape and typeahead", async ({ page, mock, isMobile }) => {
    test.skip(isMobile, "keyboard flow is desktop-only")
    void mock
    await openOverview(page)
    const trigger = COMPARE(page)
    await trigger.focus()
    await page.keyboard.press("ArrowDown")
    const list = listbox(page)
    await expect(list).toBeVisible()
    await page.keyboard.press("End")
    await expect(list.getByRole("option", { name: "vs previous year" })).toBeFocused()
    await page.keyboard.press("Home")
    await expect(list.getByRole("option", { name: "Compare: as designed" })).toBeFocused()
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("ArrowDown")
    await page.keyboard.press("Enter")
    await expect(list).toBeHidden()
    await expect(trigger).toHaveText("vs previous period")
    await expect(trigger).toBeFocused()

    await page.keyboard.press("ArrowDown")
    await expect(list).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(list).toBeHidden()
    await expect(trigger).toHaveText("vs previous period")
    await expect(trigger).toBeFocused()

    await page.keyboard.press("ArrowDown")
    await page.keyboard.type("compare: o")
    await expect(list.getByRole("option", { name: "Compare: off" })).toBeFocused()
    await page.keyboard.press("Enter")
    await expect(trigger).toHaveText("Compare: off")
    await expect(page).toHaveURL(/cmp=none/)
  })

  test("is disabled without a bounded date range", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/overview?range=all")
    await hydrated(page)
    await expect(COMPARE(page)).toBeDisabled()
  })
})

test.describe("themed select: dialogs and forms", () => {
  test("inside a dialog, Escape closes only the list and focus returns to the trigger", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/analytics/explore")
    await hydrated(page)
    await page.getByRole("button", { name: /Save to dashboard/ }).click()
    const dialog = page.getByRole("dialog", { name: "Save to dashboard" })
    await expect(dialog).toBeVisible()
    const trigger = dialog.getByRole("combobox", { name: "Dashboard" })
    const list = await openSelect(page, trigger)
    // Above the dialog's overlay, not hidden behind it.
    const l = await box(list)
    expect(await page.evaluate((p) => document.elementFromPoint(p.x, p.y)?.closest("[role=listbox]") !== null, { x: l.x + l.width / 2, y: l.y + 10 })).toBe(true)
    await page.keyboard.press("Escape")
    await expect(list).toBeHidden()
    await expect(dialog).toBeVisible()
    await expect(trigger).toBeFocused()

    await pickOption(page, trigger, "New dashboard…")
    await expect(dialog.getByLabel("New dashboard name")).toBeVisible()
  })

  test("an edit-form select sends only the changed field and keeps its label", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b01/edit")
    const binding = page.getByRole("combobox", { name: "Binding" })
    await expect(binding).toHaveText("Paperback")
    await pickOption(page, binding, "Hardcover")
    await expect(binding).toHaveText("Hardcover")
    const patch = page.waitForRequest((r) => r.method() === "PATCH" && r.url().includes("/books/b01"))
    await page.getByRole("button", { name: "Save changes" }).click()
    expect((await patch).postDataJSON()).toEqual({ binding: "hardcover" })
  })

  test("a settings select marks the form dirty", async ({ page, mock }) => {
    mock.session.authed = true
    await page.goto("/settings?tab=library")
    await hydrated(page)
    await expect(page.locator("select")).toHaveCount(0)
    const currency = page.getByRole("combobox", { name: "Currency" })
    await expect(page.getByText("Everything is saved")).toBeVisible()
    await pickOption(page, currency, "CHF")
    await expect(currency).toHaveText("CHF")
    await expect(page.getByText("Unsaved changes")).toBeVisible()
  })
})

test.describe("themed select: layout and motion", () => {
  test("opening and closing never moves the page: no scroll jump, no scrollbar toggle, no layout shift", async ({ page, mock }) => {
    mock.session.authed = true
    await openAdd(page, "/books/b01/edit")
    const binding = page.getByRole("combobox", { name: "Binding" })
    // Centred: clear of the sticky save bar, so Playwright never has to scroll to click, which would fake a jump.
    await binding.evaluate((el) => el.scrollIntoView({ block: "center" }))
    await page.evaluate(() => {
      const w = window as unknown as { __shift: number }
      w.__shift = 0
      new PerformanceObserver((l) => l.getEntries().forEach((e) => (w.__shift += (e as unknown as { hadRecentInput: boolean; value: number }).hadRecentInput ? 0 : (e as unknown as { value: number }).value))).observe({ type: "layout-shift", buffered: false })
    })
    const snapshot = () =>
      page.evaluate(() => ({
        gutter: window.innerWidth - document.documentElement.clientWidth,
        scrollY: window.scrollY,
        fieldTop: document.querySelector("[data-field=binding]")?.getBoundingClientRect().top,
        mainWidth: document.querySelector("main")?.getBoundingClientRect().width,
        docHeight: document.documentElement.scrollHeight,
      }))
    // The page itself must be at rest first (the form eases its sections in), or the comparison would measure that.
    let last = ""
    await expect
      .poll(async () => {
        const now = JSON.stringify(await snapshot())
        const unchanged = now === last
        last = now
        return unchanged
      })
      .toBe(true)
    const before = await snapshot()
    const list = await openSelect(page, binding)
    const open = await snapshot()
    // A real pointer click: Playwright's own click would scroll the page to "reveal" the option and fake a jump.
    const target = await box(list.getByRole("option", { name: "Hardcover" }))
    await page.mouse.click(target.x + target.width / 2, target.y + target.height / 2)
    await expect(list).toBeHidden()
    const after = await snapshot()
    expect(open).toEqual(before)
    expect(after).toEqual(before)
    expect(await page.evaluate(() => (window as unknown as { __shift: number }).__shift)).toBe(0)
  })

  test("the popover is dark in the dark theme and paper in the light one", async ({ page, mock }) => {
    void mock
    await openOverview(page)
    const bg = async (scheme: "light" | "dark") => {
      await page.emulateMedia({ colorScheme: scheme })
      await expect(page.locator("html")).toHaveClass(scheme === "dark" ? /dark/ : /^(?!.*dark)/)
      await openSelect(page, COMPARE(page))
      const colour = await page.locator("[data-slot=select-content]").evaluate((el) => getComputedStyle(el).backgroundColor)
      await page.keyboard.press("Escape")
      await expect(listbox(page)).toBeHidden()
      return luminance(colour)
    }
    expect(await bg("light")).toBeGreaterThan(0.8)
    expect(await bg("dark")).toBeLessThan(0.2)
  })

  test("respects reduced motion", async ({ page, mock }) => {
    void mock
    await page.emulateMedia({ reducedMotion: "reduce" })
    await openOverview(page)
    await openSelect(page, COMPARE(page))
    const duration = await page.locator("[data-slot=select-content]").evaluate((el) => parseFloat(getComputedStyle(el).animationDuration))
    expect(duration).toBeLessThan(0.001)
  })

  test("touch devices get 44px targets; precise pointers keep the compact size", async ({ page, mock, hasTouch }) => {
    void mock
    await openOverview(page)
    const trigger = COMPARE(page)
    const list = await openSelect(page, trigger)
    const triggerHeight = (await box(trigger)).height
    const rows = await Promise.all((await list.getByRole("option").all()).map(async (o) => (await box(o)).height))
    if (hasTouch) {
      expect(triggerHeight).toBeGreaterThanOrEqual(44)
      for (const h of rows) expect(h).toBeGreaterThanOrEqual(44)
    } else {
      expect(triggerHeight).toBeLessThan(40)
      for (const h of rows) expect(h).toBeLessThan(36)
    }
  })
})
