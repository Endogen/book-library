import type { Locator, Page } from "@playwright/test"
import { expect, test } from "./support/test"

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** The first editable rating on the detail page (the hero's; the facts section has a second one). */
const slider = (page: Page) => page.getByRole("slider", { name: "Rating" }).first()
const valueOf = async (s: Locator) => Number(await s.getAttribute("aria-valuenow"))

/** Pointer position inside star `n` (1-based): `side` 0.25 is its left half, 0.75 its right half. */
async function pointOn(s: Locator, n: number, side: number) {
  await s.scrollIntoViewIfNeeded()
  const star = s.locator("svg[data-star]").nth(n - 1)
  // Wait until the box stops moving (entrance animations, a star still popping from the previous click).
  let box = await star.boundingBox()
  for (let i = 0; i < 40; i++) {
    await s.page().waitForTimeout(50)
    const next = await star.boundingBox()
    if (box && next && Math.abs(next.x - box.x) < 0.05 && Math.abs(next.y - box.y) < 0.05 && Math.abs(next.width - box.width) < 0.05) {
      box = next
      break
    }
    box = next
  }
  if (!box) throw new Error(`star ${n} has no box`)
  // The pointer is measured against the unscaled slot, so aim by the slot's width, not the (possibly scaled) svg.
  const slot = star.locator("xpath=ancestor::*[@data-star-slot]")
  const slotBox = (await slot.boundingBox()) ?? box
  return { x: slotBox.x + slotBox.width * side, y: slotBox.y + slotBox.height / 2 }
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
    test.setTimeout(150_000)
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

  test("hovering never moves or resizes anything around the stars", async ({ page, mock }) => {
    await openOwnerBook(page, mock)
    const s = slider(page)
    await page.waitForTimeout(1200) // let the hero's entrance animation finish
    const root = page.locator("[data-rating-root]").first()
    const h1 = page.getByRole("heading", { level: 1 })
    const snap = async () => ({ root: await root.boundingBox(), h1: await h1.boundingBox(), slider: await s.boundingBox() })
    const before = await snap()
    for (let n = 1; n <= 5; n++) {
      for (const side of [0.25, 0.75]) {
        const { x, y } = await pointOn(s, n, side)
        await page.mouse.move(x, y, { steps: 3 })
        await page.waitForTimeout(60)
        expect(await snap()).toEqual(before)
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
    await page.waitForTimeout(150)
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
