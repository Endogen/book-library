import { expect, test } from "./support/test"

/**
 * The top bar never pushes the page sideways. Its fullest form is the owner's, on the collection page (every nav link,
 * the view switcher, Add book). The search is the one item that gives; at every width where the layout switches, it
 * must still have room to give, because fonts differ between systems (Linux text ran ~10px wider than Windows here).
 */
const WIDTHS = [768, 1023, 1024, 1279, 1280, 1536]
const HEADROOM = 40

test("the owner's top bar fits the page at every breakpoint, with room to spare", async ({ page, mock }) => {
  mock.session.authed = true
  await page.goto("/")
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
  await expect(page.getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Wishlist" })).toBeAttached()

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 800 })
    const measure = () => page.evaluate(() => {
      const row = document.querySelector("header > div")!
      const edge = row.getBoundingClientRect().right - parseFloat(getComputedStyle(row).paddingRight)
      const search = document.querySelector("header [role=search]")!
      const visible = [...row.querySelectorAll("*")].filter((el) => el.getBoundingClientRect().width > 0)
      return {
        sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        spill: Math.max(...visible.map((el) => el.getBoundingClientRect().right)) - edge,
        give: search.getBoundingClientRect().width - parseFloat(getComputedStyle(search).minWidth),
      }
    })
    // the book grid re-lays out a moment after a resize, so wait for the page to settle before reading the bar
    await expect.poll(async () => (await measure()).sideways, `${width}px: the page does not scroll sideways`).toBeLessThanOrEqual(0)
    const fit = await measure()
    expect(fit.spill, `${width}px: nothing sticks out of the bar`).toBeLessThanOrEqual(0.5)
    expect(fit.give, `${width}px: the search can still shrink ${HEADROOM}px`).toBeGreaterThanOrEqual(HEADROOM)
  }
})
