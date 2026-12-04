import type { Locator, Page } from "@playwright/test"
import { fullyOpaque, nextFrames, restingBox } from "./support/settle"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** The first editable rating on the detail page (the hero's; the facts section has a second one). */
const slider = (page: Page) => page.getByRole("slider", { name: "Rating" }).first()
const valueOf = async (s: Locator) => Number(await s.getAttribute("aria-valuenow"))

/** Pointer position inside star `n` (1-based): `side` 0.25 is its left half, 0.75 its right half. */
async function pointOn(s: Locator, n: number, side: number) {
  await s.scrollIntoViewIfNeeded()
  const star = s.locator("svg[data-star]").nth(n - 1)
  // The pointer is measured against the unscaled slot, so aim by the slot's box, not the (possibly scaled) svg: a star still
  // popping from the previous click does not move its slot, so only the hero's entrance animation has to be over.
  const slot = star.locator("xpath=ancestor::*[@data-star-slot]")
  await fullyOpaque(star) // a delayed fade-in sits still before it moves
  const box = await restingBox(slot)
  return { x: box.x + box.width * side, y: box.y + box.height / 2 }
}

async function rate(page: Page, n: number, side: number) {
  const { x, y } = await pointOn(slider(page), n, side)
  await page.mouse.click(x, y)
}

const valueFor = (n: number, side: number) => n - 1 + (side < 0.5 ? 0.5 : 1)

async function openOwnerBook(page: Page, mock: { session: { authed: boolean } }, path = "/books/b01") {
  mock.session.authed = true
  await page.goto(path)
  await hydrated(page)
  await expect(slider(page)).toBeVisible()
}

test.describe("rating stars: editing", () => {
  test("5.0 is reachable from 4.5 (right half of the fifth star), and from every other value", async ({ page, mock, problems }) => {
    test.setTimeout(300_000) // ~50 clicks; on a throttled WebKit tablet a rendered frame can take 300ms, and every click waits for a few
    await openOwnerBook(page, mock)
    await rate(page, 5, 0.25)
    await expect.poll(() => valueOf(slider(page))).toBe(4.5)
    await rate(page, 5, 0.75)
    await expect.poll(() => valueOf(slider(page))).toBe(5)
    // The same click again keeps 5.0: no accidental toggle-to-clear.
    await rate(page, 5, 0.75)
    await expect.poll(() => valueOf(slider(page))).toBe(5)
    await rate(page, 5, 0.25)
    await expect.poll(() => valueOf(slider(page))).toBe(4.5)
    await rate(page, 5, 0.25)
    await expect.poll(() => valueOf(slider(page))).toBe(4.5)

    const halves: [number, number][] = [
      [1, 0.25], [1, 0.75], [2, 0.25], [2, 0.75], [3, 0.25], [3, 0.75], [4, 0.25], [4, 0.75], [5, 0.25], [5, 0.75],
    ]
    for (const from of halves) {
      for (const to of [[5, 0.75], [1, 0.25]] as [number, number][]) {
        await rate(page, ...from)
        await expect.poll(() => valueOf(slider(page))).toBe(valueFor(...from))
        await rate(page, ...to)
        await expect.poll(() => valueOf(slider(page))).toBe(valueFor(...to))
      }
    }
    expect(problems).toEqual([])
  })

  test("the far right edge of the fifth star is still 5.0 with the number label beside it", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    await rate(page, 5, 0.25)
    await expect.poll(() => valueOf(slider(page))).toBe(4.5)
    const { x, y } = await pointOn(slider(page), 5, 0.98)
    await page.mouse.click(x, y)
    await expect.poll(() => valueOf(slider(page))).toBe(5)
  })

  test("a tap on the right half works without hover (touch)", async ({ page, mock }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch, "needs a touch device")
    await openOwnerBook(page, mock)
    await rate(page, 5, 0.25)
    await expect.poll(() => valueOf(slider(page))).toBe(4.5)
    const { x, y } = await pointOn(slider(page), 5, 0.75)
    await page.touchscreen.tap(x, y)
    await expect.poll(() => valueOf(slider(page))).toBe(5)
  })

  test("keyboard: arrows step by half a star, Home and End jump, ARIA slider semantics", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    const s = slider(page)
    await expect(s).toHaveAttribute("aria-valuemin", "0")
    await expect(s).toHaveAttribute("aria-valuemax", "5")
    await rate(page, 5, 0.25)
    await expect(s).toHaveAttribute("aria-valuetext", "4.5 out of 5")
    await s.focus()
    await page.keyboard.press("ArrowRight")
    await expect.poll(() => valueOf(s)).toBe(5)
    await page.keyboard.press("ArrowRight")
    await expect.poll(() => valueOf(s)).toBe(5)
    await page.keyboard.press("ArrowLeft")
    await expect.poll(() => valueOf(s)).toBe(4.5)
    await page.keyboard.press("Home")
    await expect.poll(() => valueOf(s)).toBe(0)
    await page.keyboard.press("End")
    await expect.poll(() => valueOf(s)).toBe(5)
  })

  test("an explicit Clear button removes the rating", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    await page.getByRole("button", { name: "Clear rating" }).first().click()
    await expect(slider(page)).toHaveAttribute("aria-valuetext", "Not rated")
    await expect(page.getByRole("button", { name: "Clear rating" }).first()).toBeHidden()
    await rate(page, 2, 0.75)
    await expect.poll(() => valueOf(slider(page))).toBe(2)
  })

  test("the edit form's rating reaches 5.0 from 4.5 too", async ({ page, mock }) => {
    await openOwnerBook(page, mock, "/books/b01/edit")
    await rate(page, 5, 0.25)
    await expect.poll(() => valueOf(slider(page))).toBe(4.5)
    await rate(page, 5, 0.75)
    await expect.poll(() => valueOf(slider(page))).toBe(5)
  })
})

test.describe("rating stars: hover preview", () => {
  test.skip(({ isMobile }) => isMobile, "hover needs a mouse")

  test("previews the hovered half star live, then reverts to the committed value", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    const s = slider(page)
    await rate(page, 3, 0.75)
    await expect.poll(() => valueOf(s)).toBe(3)
    const { x, y } = await pointOn(s, 5, 0.25)
    await page.mouse.move(x, y, { steps: 4 })
    await expect(s).toHaveAttribute("data-preview", "4.5")
    await expect(s).toHaveAttribute("aria-valuenow", "3") // a preview is not a commitment
    await expect(page.getByTestId("rating-number").first()).toHaveText("4.5")
    const right = await pointOn(s, 5, 0.75)
    await page.mouse.move(right.x, right.y, { steps: 2 })
    await expect(s).toHaveAttribute("data-preview", "5")
    await page.mouse.move(5, 5, { steps: 3 })
    await expect(s).not.toHaveAttribute("data-preview", /.+/)
    await expect(page.getByTestId("rating-number").first()).toHaveText("3.0")
  })

  test("the number beside the stars keeps its width when digits are not all the same width (a font without tabular figures, as on Linux)", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    // Georgia's figures are proportional: "1.0" is narrower than "5.0".
    await page.addStyleTag({ content: '[data-testid="rating-number"] { font-family: Georgia, serif !important; font-variant-numeric: proportional-nums !important; }' })
    const s = slider(page)
    const root = page.locator("[data-rating-root]").first()
    await Promise.all([fullyOpaque(root), restingBox(root, 0.001)])
    const widthWithin = async (n: number, side: number) => {
      const { x, y } = await pointOn(s, n, side)
      await page.mouse.move(x, y, { steps: 3 })
      await expect.poll(() => s.evaluate((el) => el.getAttribute("data-preview") ?? el.getAttribute("aria-valuenow"))).toBe(String(valueFor(n, side)))
      await nextFrames(page, 3)
      return (await root.boundingBox())?.width ?? 0
    }
    const wide = await widthWithin(5, 0.75) // 5.0
    const narrow = await widthWithin(1, 0.75) // 1.0
    expect(narrow, "root width at 1.0 vs 5.0").toBeCloseTo(wide, 1)
  })

  test("hovering never moves or resizes anything around the stars", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    const s = slider(page)
    const root = page.locator("[data-rating-root]").first()
    const h1 = page.getByRole("heading", { level: 1 })
    // The hero's entrance animation has finished: everything faded in, then nothing moved for a few frames.
    await Promise.all([fullyOpaque(root), fullyOpaque(h1)])
    await Promise.all([restingBox(root, 0.001), restingBox(h1, 0.001)])
    const snap = async () => ({ root: await root.boundingBox(), h1: await h1.boundingBox(), slider: await s.boundingBox() })
    const before = await snap()
    for (let n = 1; n <= 5; n++) {
      for (const side of [0.25, 0.75]) {
        const { x, y } = await pointOn(s, n, side)
        await page.mouse.move(x, y, { steps: 3 })
        // The hover has taken effect: the preview shows the hovered value (none is shown when it equals the committed one).
        await expect.poll(() => s.evaluate((el) => el.getAttribute("data-preview") ?? el.getAttribute("aria-valuenow"))).toBe(String(valueFor(n, side)))
        await nextFrames(page, 3) // ...and had its frames to move something
        const now = await snap()
        for (const [name, was] of Object.entries(before)) for (const k of ["x", "y", "width", "height"] as const) expect(now[name as keyof typeof now]?.[k], `${name}.${k} while hovering star ${n} at ${side}`).toBeCloseTo(was![k], 1)
      }
    }
  })

  test("full motion plays the glow, reduced motion plays nothing", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    await page.evaluate(() => window.localStorage.setItem("codex.prefs", JSON.stringify({ motion: "full", density: "comfortable" })))
    await page.reload()
    await hydrated(page)
    let p = await pointOn(slider(page), 4, 0.75)
    await page.mouse.move(p.x, p.y, { steps: 3 })
    await expect(page.locator("[data-rating-fx='glow']").first()).toBeAttached()

    await page.mouse.move(5, 5)
    await page.evaluate(() => window.localStorage.setItem("codex.prefs", JSON.stringify({ motion: "reduce", density: "comfortable" })))
    await page.reload()
    await hydrated(page)
    await expect(page.locator("html")).toHaveAttribute("data-motion", "reduce")
    p = await pointOn(slider(page), 4, 0.75)
    await page.mouse.move(p.x, p.y, { steps: 3 })
    await expect(slider(page)).toHaveAttribute("data-preview", "4")
    await rate(page, 4, 0.75)
    await expect(slider(page)).toHaveAttribute("aria-valuenow", "4") // committed: the glow would play now
    await nextFrames(page, 4)
    await expect(page.locator("[data-rating-fx]")).toHaveCount(0)
  })
})

test.describe("rating stars: read only", () => {
  test("visitors see static, non-interactive stars", async ({ page, mock }) => {
    void mock
    await page.goto("/books/b01")
    await hydrated(page)
    await expect(page.getByRole("slider", { name: "Rating" })).toHaveCount(0)
    await expect(page.getByRole("img", { name: "Rated 5 out of 5" }).first()).toBeVisible()
  })
})
