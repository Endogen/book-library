import { expect, test as base } from "@playwright/test"
import { mockApi, type InstalledMock } from "./mock-api"

interface Fixtures {
  /** Mocked backend for this test's page. Starts signed out; set `session.authed` or use `signedIn`. */
  mock: InstalledMock
  /** Console errors and uncaught page errors collected during the test. */
  problems: string[]
}

/** Errors that are noise in dev (HMR websockets, DevTools hints) and not app problems. */
const IGNORED = [/Download the React DevTools/i, /\[HMR\]/i, /favicon/i]

export const test = base.extend<Fixtures>({
  mock: async ({ page }, use) => {
    await use(await mockApi(page))
  },
  problems: async ({ page }, use) => {
    const problems: string[] = []
    page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`))
    page.on("console", (m) => {
      if (m.type() === "error" && !IGNORED.some((re) => re.test(m.text()))) problems.push(`console: ${m.text()}`)
    })
    await use(problems)
  },
})

export { expect }

/** Asserts the page has no horizontal scroll (checked on the document element). */
export async function expectNoHorizontalScroll(page: import("@playwright/test").Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(1)
}
