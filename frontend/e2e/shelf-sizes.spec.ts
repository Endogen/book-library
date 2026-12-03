import type { Page } from "@playwright/test"
import { bigLibraryURL } from "./support/big-library"
import { expect, test } from "./support/test"

/**
 * The shelf draws every book from its measurements at ONE px-per-mm scale: a tall hardcover next to a small paperback and
 * a thick tome come out in proportion, and books nobody measured still stand on the shelf (as estimates).
 * Runs against the 64-book library (generated heights 170-262 mm, ~15 % without dimensions).
 */
test.use({ baseURL: bigLibraryURL() })

interface Dims {
  height_mm: number | null
  width_mm: number | null
  thickness_mm: number | null
}
interface Rendered {
  id: string
  w: number
  h: number
}

async function shelfBooks(page: Page): Promise<{ rendered: Rendered[]; dims: Map<string, Dims | null> }> {
  await page.goto("/?view=shelf")
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  await expect.poll(() => page.locator("[data-shelf-book]").count()).toBeGreaterThan(10)
  const api = await page.request.get("/api/v1/books?limit=200")
  const items = (await api.json()).items as { id: string; dimensions: Dims | null }[]
  const rendered = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>(".cx-book")].map((el) => ({ id: el.querySelector("[data-shelf-book]")!.getAttribute("data-id")!, w: el.offsetWidth, h: el.offsetHeight })),
  )
  return { rendered, dims: new Map(items.map((b) => [b.id, b.dimensions])) }
}

test.describe("shelf: book sizes follow the measurements", () => {
  test("height and spine width are proportional to height_mm and thickness_mm, one scale for every book", async ({ page }) => {
    const { rendered, dims } = await shelfBooks(page)
    const tall = rendered.filter((r) => dims.get(r.id)?.height_mm)
    expect(tall.length, "measured books on screen").toBeGreaterThan(8)
    const perMm = tall.map((r) => r.h / dims.get(r.id)!.height_mm!)
    expect(Math.max(...perMm) - Math.min(...perMm), "px per mm of height").toBeLessThan(0.01)

    const scale = Math.max(...perMm)
    const spined = rendered.filter((r) => {
      const mm = dims.get(r.id)?.thickness_mm
      return mm && mm * scale > 16 && mm * scale < 140 // inside the spine clamp
    })
    expect(spined.length).toBeGreaterThan(8)
    for (const r of spined) expect(Math.abs(r.w - dims.get(r.id)!.thickness_mm! * scale), `spine of ${r.id}`).toBeLessThanOrEqual(0.8)
  })

  test("the tallest and the shortest measured book differ by their real ratio", async ({ page }) => {
    const { rendered, dims } = await shelfBooks(page)
    const measured = rendered.filter((r) => dims.get(r.id)?.height_mm).sort((a, b) => dims.get(a.id)!.height_mm! - dims.get(b.id)!.height_mm!)
    const [small, big] = [measured[0], measured[measured.length - 1]]
    const mmRatio = dims.get(big.id)!.height_mm! / dims.get(small.id)!.height_mm!
    expect(mmRatio, "the library has real variety").toBeGreaterThan(1.2)
    expect(big.h / small.h).toBeCloseTo(mmRatio, 1)
  })

  test("books without dimensions still stand on the shelf at a believable estimated size", async ({ page }) => {
    const { rendered, dims } = await shelfBooks(page)
    const bare = rendered.filter((r) => !dims.get(r.id))
    const measured = rendered.filter((r) => dims.get(r.id)?.height_mm)
    test.skip(bare.length === 0, "no unmeasured book scrolled into the first shelves")
    const typical = measured.reduce((sum, r) => sum + r.h, 0) / measured.length
    for (const r of bare) {
      expect(r.w, `spine of unmeasured ${r.id}`).toBeGreaterThanOrEqual(14)
      expect(r.h / typical, `height of unmeasured ${r.id}`).toBeGreaterThan(0.7)
      expect(r.h / typical).toBeLessThan(1.3)
    }
  })
})
