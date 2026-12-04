import { expect, test } from "./support/test"

/**
 * The status of a book page is the server's answer, so these look at the document response itself: the page
 * streams from a prerendered shell (Cache Components), which has already committed to 200 by the time a component
 * could call `notFound()`. The decision is made before it, in `src/proxy.ts`. The Next server asks the node mock
 * (E2E_MOCK_PORT), which answers 404 for an id it does not know.
 */
const PAGES = ["", "/edit", "/read"]

test.describe("HTTP status of a book page", () => {
  for (const suffix of PAGES) {
    test(`/books/<id>${suffix} answers 200 for a book that exists`, async ({ page }) => {
      const response = await page.goto(`/books/b01${suffix}`)
      expect(response?.status()).toBe(200)
    })

    test(`/books/<id>${suffix} answers 404 for an id the backend does not know`, async ({ page }) => {
      const response = await page.goto(`/books/no-such-book${suffix}`)
      expect(response?.status()).toBe(404)
      await expect(page).toHaveTitle("Book not found · Codex")
      await expect(page.getByRole("heading", { level: 1, name: "This page is not on our shelves" })).toBeVisible()
    })
  }
})
