import { expect, test } from "./support/test"

/**
 * `<html data-hydrated>` promises that every part of the page is live, so a test may act the moment it appears. The
 * harshest test of that promise: open a modal synchronously when the flag flips. A modal marks everything behind it
 * inert (`aria-hidden`, `inert`); if a Suspense section of the page is still server HTML at that moment, React later
 * hydrates it against attributes it did not render and logs a mismatch.
 */
const ROUTES = ["/", "/books/b01", "/analytics", "/settings", "/add/manual", "/add/shared?shared=1", "/wishlist", "/login"]

test.describe("the hydrated flag", () => {
  for (const route of ROUTES) {
    test(`${route}: a modal opened the instant the flag appears finds every part of the page live`, async ({ page, mock, problems }) => {
      mock.session.authed = route !== "/login"
      await page.addInitScript(() => {
        // Init scripts run before the parser has created <html>, so watch the whole document for the attribute.
        new MutationObserver((_, observer) => {
          if (document.documentElement.dataset.hydrated !== "true") return
          observer.disconnect()
          window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true, bubbles: true }))
        }).observe(document, { attributes: true, attributeFilter: ["data-hydrated"], subtree: true })
      })
      await page.goto(route)
      await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible()
      await page.waitForLoadState("networkidle")
      expect(problems.filter((p) => /hydrat/i.test(p))).toEqual([])
    })
  }
})
