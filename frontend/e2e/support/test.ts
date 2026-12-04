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

/**
 * When a page navigates while a fetch is in flight, WebKit reports the load it cancelled itself as an uncaught
 * "<url> due to access control checks" page error, even though every request in the app is handled (react-query
 * catches them) and no request is cross-origin here (the app talks to its own origin). It is the browser's cancel
 * notice, not an app problem, and it only occurs in WebKit, so only that exact message in WebKit is ignored.
 */
const isWebKitCancelNoise = (browser: string, message: string) => browser === "webkit" && /due to access control checks\.?$/.test(message)

export const test = base.extend<Fixtures>({
  mock: async ({ page }, use) => {
    await use(await mockApi(page))
  },
  problems: async ({ page, browserName }, use) => {
    const problems: string[] = []
    page.on("pageerror", (e) => {
      if (!isWebKitCancelNoise(browserName, e.message)) problems.push(`pageerror: ${e.message}`)
    })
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
