import type { Locator, Page } from "@playwright/test"
import { bigLibraryURL } from "./support/big-library"
import { holes, largestMove, measureBook, seams, showHoles, type Measured } from "./support/box-probe"
import { expect, test } from "./support/test"

/**
 * Every book on the shelf is a closed box: its spine, top and cover/back boards meet at shared corners, and no part of
 * the shelf shows through it. Checked for the first, middle and last book of a full shelf, at rest and on every frame of
 * the pull-out and of the slide back, with the page clock paused between frames (Playwright's clock drives the
 * requestAnimationFrame loop the animation runs on), so each frame is measured and screenshotted standing still.
 *
 * The faces' corners are probed in the page (support/box-probe.ts): the browser says where it drew them.
 *
 * Two things about the browsers under test:
 *  - motion 14 hands transform animations to the browser (WAAPI), whose timeline the page clock does not drive; the spec
 *    hides `Element.prototype.animate`, so motion runs them on its own frame loop. Same values, same spring, steppable.
 *  - Playwright's WebKit on Windows draws no CSS 3D at all (perspective and 3D rotations are flattened; Safari and WebKit
 *    on Linux do draw them). There the frames where the book is a 3D box cannot be measured; the resting (flat) book,
 *    the return to rest and the stacking order still are, and the test notes what it skipped.
 */
test.use({ baseURL: bigLibraryURL() })

/** One animation frame of the page's (paused) clock. */
const FRAME = 16
/** Frames to step through: long enough for the spring to settle (it is ~0.6-0.9 s). */
const MAX_FRAMES = 120
/** Frames whose pixels are checked for holes (a screenshot each); every frame is checked for seams. */
const PIXEL_FRAMES = new Set([1, 3, 6, 10, 16])

async function openShelf(page: Page) {
  await page.addInitScript(() => delete (Element.prototype as { animate?: unknown }).animate)
  await page.clock.install()
  await page.goto("/?view=shelf")
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  await expect.poll(() => page.locator('[data-shelf-book][data-row="0"]').count()).toBeGreaterThan(8)
  await page.locator(".cx-bay").first().evaluate((el) => el.scrollIntoView({ block: "center" }))
  await page.mouse.move(1, 1)
  await showHoles(page)
  // let the scroll and any entrance settle in real (fake-clock) time, then stop the clock: from here on time moves only by `step`
  await page.clock.runFor(1000)
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000)
}

/** The first, the middle (the one the shelf's middle passes through, or the nearest) and the last book of the first shelf. */
async function pick(page: Page, which: "first" | "middle" | "last"): Promise<string> {
  return page.evaluate((w) => {
    const books = [...document.querySelectorAll<HTMLElement>('[data-shelf-book][data-row="0"]')]
    if (w === "first") return books[0].dataset.id!
    if (w === "last") return books[books.length - 1].dataset.id!
    const shelf = document.querySelector(".cx-bay")!.getBoundingClientRect()
    const centre = shelf.x + shelf.width / 2
    const dist = (b: HTMLElement) => {
      const r = b.getBoundingClientRect()
      return r.left <= centre && r.right >= centre ? 0 : Math.min(Math.abs(r.left - centre), Math.abs(r.right - centre))
    }
    return books.reduce((best, b) => (dist(b) < dist(best) ? b : best)).dataset.id!
  }, which)
}

/** Whether the engine draws CSS perspective: a face turned in 3D has edges of different lengths on screen. */
function renders3d(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const stage = document.createElement("div")
    stage.style.cssText = "position:fixed;left:0;top:0;width:100px;height:100px;perspective:200px"
    stage.innerHTML = '<div style="width:100px;height:100px;transform:rotateY(50deg)"><i style="position:absolute;left:0;top:0"></i><i style="position:absolute;right:0;top:0"></i></div>'
    document.body.appendChild(stage)
    const [a, b] = [...stage.querySelectorAll("i")].map((i) => i.getBoundingClientRect().y)
    stage.remove()
    return Math.abs(a - b) > 1
  })
}

let draws3d = true

async function expectClosed(page: Page, m: Measured, label: string, pixels: boolean) {
  if (m.solid && !draws3d) return
  expect(seams(m), `${label}: faces that do not meet`).toEqual([])
  if (pixels) expect((await holes(page, m)).slice(0, 12), `${label}: shelf showing through the book`).toEqual([])
}

const isActive = (book: Locator) => book.locator("xpath=..").getAttribute("data-active")

/** Steps the clock a frame at a time until the book is back to flat (resting) or still pulled out and motionless, checking every frame. */
async function stepThrough(page: Page, id: string, phase: string, until: (m: Measured, prev: Measured) => boolean, onFrame?: (m: Measured, i: number) => void) {
  let prev = await measureBook(page, id)
  for (let i = 1; i <= MAX_FRAMES; i++) {
    await page.clock.runFor(FRAME)
    const m = await measureBook(page, id)
    await expectClosed(page, m, `${phase}, frame ${i}${m.solid ? " (3D)" : " (flat)"}`, PIXEL_FRAMES.has(i))
    onFrame?.(m, i)
    if (until(m, prev)) return m
    prev = m
  }
  throw new Error(`${phase}: the book never came to rest`)
}

for (const which of ["first", "middle", "last"] as const) {
  test(`the ${which} book of a shelf is a closed box at rest, pulled out, and on every frame in between`, async ({ page, hasTouch }) => {
    test.setTimeout(180_000)
    await openShelf(page)
    draws3d = await renders3d(page)
    if (!draws3d) test.info().annotations.push({ type: "skipped", description: "this WebKit build draws no CSS 3D: the frames where the book is a 3D box are not measured" })
    const id = await pick(page, which)
    const book = page.locator(`[data-shelf-book][data-id="${id}"]`)

    const rest = await measureBook(page, id)
    expect(rest.solid, "a resting book is drawn flat").toBe(false)
    expect(Object.keys(rest.faces).sort(), "faces turned toward the eye at rest").toEqual(
      which === "first" ? ["cover", "spine", "top"] : which === "last" ? ["back", "spine", "top"] : expect.arrayContaining(["spine", "top"]),
    )
    await expectClosed(page, rest, "at rest", true)

    // pull it out: hover with a mouse, tap with a finger
    if (hasTouch) await book.tap()
    else await book.hover()
    await expect.poll(() => isActive(book)).toBe("true")
    const first = await measureBook(page, id)
    expect(first.solid, "a moving book is a 3D box").toBe(true)
    if (draws3d) expect(largestMove(rest, first), "switching to 3D moves no corner (the first frame is the resting box)").toBeLessThan(0.75)
    await expectClosed(page, first, "pull-out, frame 0", true)
    let still = 0
    const out = await stepThrough(page, id, "pull-out", (m, prev) => (still = largestMove(m, prev) < 0.01 ? still + 1 : 0) >= 4)
    if (draws3d) expect(largestMove(first, out), "the book did come out (its boards turned)").toBeGreaterThan(8)
    await expectClosed(page, out, "pulled out", true)

    // let go: the mouse leaves (after the 90 ms grace) / a tap elsewhere
    if (hasTouch) {
      const bay = (await page.locator(".cx-bay").first().boundingBox())!
      await page.touchscreen.tap(bay.x + bay.width / 2, bay.y + 6)
    } else {
      await page.mouse.move(1, 1)
      await page.clock.runFor(100)
    }
    await expect.poll(() => isActive(book)).toBe("false")
    let lastSolid = await measureBook(page, id)
    expect(lastSolid.solid, "the book stays a 3D box while it slides back").toBe(true)
    const home = await stepThrough(
      page,
      id,
      "slide back",
      (m) => !m.solid,
      (m, i) => {
        if (!m.solid) return
        lastSolid = m
        for (const side of ["left", "right"] as const) {
          const z = m.z[side]
          if (z !== null) expect(m.z.self, `slide back, frame ${i}: in front of its ${side} neighbour`).toBeGreaterThan(z)
        }
      },
    )
    if (draws3d) expect(largestMove(lastSolid, home), "switching back to flat moves no corner").toBeLessThan(0.75)
    expect(largestMove(rest, home), "the book is back where it was").toBeLessThan(0.75)
    await expectClosed(page, home, "back at rest", true)
  })
}

test("every book of the first shelf is a closed box at rest", async ({ page }) => {
  await openShelf(page)
  const ids = await page.locator('[data-shelf-book][data-row="0"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id!))
  expect(ids.length).toBeGreaterThan(8)
  for (const id of ids) await expectClosed(page, await measureBook(page, id), `book ${id}`, true)
})
