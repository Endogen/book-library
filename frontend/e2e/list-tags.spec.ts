import type { Locator, Page } from "@playwright/test"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** Dune's tags: classic, desert, politics. "classic" is first, so it is shown at every width. */
const tagsCell = (page: Page) => page.locator('[data-list-row][data-id="b01"]').getByRole("cell").filter({ has: page.getByText("classic", { exact: true }) })

/** What the cell shows, and whether anything spills past its padding or is cut short. */
const read = (cell: Locator) =>
  cell.evaluate((el) => {
    const chips = [...el.querySelectorAll<HTMLElement>("span[title] > span")]
    const style = getComputedStyle(el)
    const edge = el.getBoundingClientRect().right - parseFloat(style.paddingRight)
    const tags = chips.filter((c) => !/^\+\d+$/.test(c.textContent ?? ""))
    return {
      width: el.getBoundingClientRect().width,
      shown: tags.length,
      more: chips.find((c) => /^\+\d+$/.test(c.textContent ?? ""))?.textContent ?? null,
      spill: Math.max(...chips.map((c) => c.getBoundingClientRect().right)) - edge,
      cut: tags.some((c) => c.scrollWidth > c.clientWidth),
    }
  })

/** Presses `key` on the handle until the column stops changing width, reading the cell after every step. */
async function sweep(handle: Locator, cell: Locator, key: string) {
  const seen = [await read(cell)]
  for (let step = 0; step < 80; step++) {
    await handle.press(key)
    const state = await read(cell)
    if (Math.abs(state.width - seen[seen.length - 1].width) < 1) break
    seen.push(state)
  }
  return seen
}

test.describe("list view tags", () => {
  test.skip(({ viewport }) => (viewport?.width ?? 1280) < 768, "phones show cards, where every tag wraps")

  test("show as many tags as the column holds, then '+N', growing and shrinking with the column", async ({ page, mock }) => {
    void mock
    await page.goto("/?view=list")
    await hydrated(page)
    const cell = tagsCell(page)
    await expect(cell).toBeVisible()
    const handle = page.getByRole("separator", { name: "Resize Tags" })

    for (let step = 0; step < 6; step++) await handle.press("Shift+ArrowRight")
    const seen = [...(await sweep(handle, cell, "ArrowLeft")), ...(await sweep(handle, cell, "ArrowRight"))]
    expect(seen[0]).toMatchObject({ shown: 3, more: null })

    for (const state of seen) {
      expect(state.spill, `${state.width}px: chips stay inside the cell`).toBeLessThanOrEqual(0.5)
      expect(state.more, `${state.width}px: the count names the hidden tags`).toBe(state.shown < 3 ? `+${3 - state.shown}` : null)
      // only a lone chip in a column too narrow for it may truncate; otherwise the fit is exact
      if (state.shown > 1) expect(state.cut, `${state.width}px: no chip is cut short`).toBe(false)
    }
    const counts = seen.map((s) => s.shown)
    expect(new Set(counts)).toEqual(new Set([1, 2, 3]))
    expect(counts.at(-1)).toBe(3)
  })
})
