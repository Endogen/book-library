import type { Page } from "@playwright/test"
import { startSampler, stopSampler, sweep, type HoverReport } from "./support/hover-sampler"
import { animationsIdle } from "./support/settle"
import { expect, test } from "./support/test"

/**
 * Hovering chart marks must never make the page shake: no scrollbar may appear or vanish on the widget or any of its
 * ancestors, the chart must keep its size, and the browser must report no layout shift. (The tooltip used to be absolutely
 * positioned inside the scrolling chart box: near an edge it widened or heightened the scrollable overflow, a scrollbar
 * appeared, the chart re-measured narrower, the bar slid away from the pointer and the tooltip came and went again.)
 */

const hydrated = async (page: Page) => {
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  await page.waitForLoadState("networkidle")
}

const DASHBOARDS = ["overview", "reading", "collecting", "authors"]

function summarise(report: HoverReport, name: string) {
  const bad = report.scrollbarToggles + report.sizeChanges + report.documentOverflowToggles
  return bad > 0 || report.layoutShift > 0.001 ? `${name}: ${JSON.stringify(report)}` : null
}

test.describe("analytics: hovering marks", () => {
  test.setTimeout(300_000)

  for (const dashboard of DASHBOARDS) {
    test(`/analytics/${dashboard}: sweeping every widget causes no scrollbar toggles, resizes or layout shifts`, async ({ page, mock }) => {
      mock.session.authed = true // the owner: every chart is drawn (a visitor gets notes where the data is private)
      await page.goto(`/analytics/${dashboard}`)
      await hydrated(page)
      await expect(page.locator("[data-widget]:visible").first()).toBeVisible()
      await page.locator("[data-widget]:visible [data-chart]").first().waitFor({ timeout: 20_000 })
      const widgets = page.locator("[data-widget]:visible")
      const total = await widgets.count()
      const failures: string[] = []
      let marksSeen = 0
      let moves = 0
      let frames = 0
      let shift = 0
      let toggles = 0
      for (let i = 0; i < total; i++) {
        const widget = widgets.nth(i)
        const marks = await widget.locator("[data-mark]").count()
        if (marks === 0) continue
        marksSeen += marks
        const title = (await widget.getAttribute("aria-label")) ?? (await widget.locator("section[aria-label]").first().getAttribute("aria-label")) ?? `widget ${i}`
        await widget.evaluate((el) => el.scrollIntoView({ block: "center" }))
        await startSampler(page, widget)
        moves += await sweep(page, widget)
        const report = await stopSampler(page)
        frames += report.frames
        shift += report.layoutShift
        toggles += report.scrollbarToggles
        const problem = summarise(report, title)
        if (problem) failures.push(problem)
      }
      test.info().annotations.push({ type: "sampled", description: `${marksSeen} marks, ${moves} pointer moves, ${frames} frames, ${toggles} scrollbar toggles, layout shift ${shift.toFixed(4)}` })
      console.log(`[hover] ${dashboard}: ${marksSeen} marks, ${moves} pointer moves, ${frames} frames, ${toggles} scrollbar toggles, layout shift ${shift.toFixed(4)}`)
      expect(marksSeen, "the dashboard has hoverable marks").toBeGreaterThan(0)
      expect(failures).toEqual([])
    })
  }

  test("a bar tooltip is a complete, unclipped card: title, series, value and the click hint", async ({ page, mock }) => {
    void mock
    await page.goto("/analytics/authors")
    await hydrated(page)
    const bar = page.locator("[data-widget]:visible svg [data-mark]").first()
    await bar.scrollIntoViewIfNeeded()
    await animationsIdle(page) // the bars grow in; hover the grown bar
    const box = await bar.boundingBox()
    if (!box) throw new Error("no bar")
    // The rightmost point of the bar: where the old tooltip was squeezed into a narrow column.
    await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2, { steps: 4 })
    const tip = page.getByRole("tooltip").filter({ hasText: "Click to filter" })
    await expect(tip).toBeVisible()
    await expect(tip).toContainText("Shift-click for actions")
    const tb = await tip.boundingBox()
    const vp = page.viewportSize()
    expect(tb).toBeTruthy()
    expect(tb!.width).toBeGreaterThan(120) // not squeezed to a sliver
    expect(tb!.height).toBeLessThan(140) // not wrapped word by word
    expect(tb!.x).toBeGreaterThanOrEqual(0)
    expect(tb!.y).toBeGreaterThanOrEqual(0)
    expect(tb!.x + tb!.width).toBeLessThanOrEqual(vp!.width)
    expect(tb!.y + tb!.height).toBeLessThanOrEqual(vp!.height)
    // It floats above the page: it neither takes part in layout nor receives the pointer.
    expect(await tip.evaluate((el) => getComputedStyle(el).position)).toBe("fixed")
    expect(await tip.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none")
    expect(await tip.evaluate((el) => el.closest("[data-chart]") === null)).toBe(true)
    await page.mouse.move(2, 2)
    await expect(page.getByRole("tooltip")).toHaveCount(0)
  })
})
