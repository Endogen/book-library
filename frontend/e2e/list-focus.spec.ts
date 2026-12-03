import { expect, test } from "./support/test"

test("closing a book preview with Esc leaves the whole row outlined, not just the cells it can reach", async ({ page, mock, isMobile }) => {
  test.skip(isMobile || (page.viewportSize()?.width ?? 0) < 768, "the table is a desktop and tablet layout")
  void mock
  await page.goto("/?view=list")
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  const row = page.locator("[data-list-row]").nth(2)
  await row.getByRole("cell").nth(3).click()
  await expect(page.getByRole("dialog")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByRole("dialog")).toBeHidden()
  await expect(row).toBeFocused()

  // The outline must be drawn above the pinned cells and span the full row.
  const ring = await row.evaluate((el) => {
    const after = getComputedStyle(el, "::after")
    const box = el.getBoundingClientRect()
    return { shadow: after.boxShadow, position: after.position, w: Math.round(Number.parseFloat(after.width)), rowW: Math.round(box.width), h: Math.round(Number.parseFloat(after.height)), rowH: Math.round(box.height), z: after.zIndex }
  })
  expect(ring.shadow).not.toBe("none")
  expect(ring.position).toBe("absolute")
  expect(ring.w).toBe(ring.rowW)
  expect(ring.h).toBeGreaterThanOrEqual(ring.rowH - 1) // the 1px bottom rule sits outside the padding box
  expect(Number(ring.z)).toBeGreaterThan(2)
})
