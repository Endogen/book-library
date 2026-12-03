import { test } from "@playwright/test"
import { expect, hydrated, signIn } from "./support"

/** Every Settings tab and Data screen, signed in, on all three form factors: no horizontal scroll and no console errors. */

const SCREENS: { url: string; ready: RegExp }[] = [
  { url: "/settings?tab=providers", ready: /providers/i },
  { url: "/settings?tab=library", ready: /library/i },
  { url: "/settings?tab=appearance", ready: /appearance/i },
  { url: "/settings?tab=security", ready: /security/i },
  { url: "/settings?tab=api", ready: /api tokens/i },
  { url: "/settings?tab=data&section=export", ready: /what to export/i },
  { url: "/settings?tab=data&section=export&scope=selection", ready: /what to export/i },
  { url: "/settings?tab=data&section=import", ready: /choose a \.codex archive/i },
  { url: "/settings?tab=data&section=import&kind=csv", ready: /choose a csv file/i },
  { url: "/settings?tab=data&section=backup", ready: /back up everything/i },
]

const IGNORED = [/Download the React DevTools/i, /\[HMR\]/i, /favicon/i]

test.describe("layout (real backend)", () => {
  for (const screen of SCREENS) {
    test(`${screen.url} fits the screen`, async ({ page }) => {
      const problems: string[] = []
      page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`))
      page.on("console", (m) => {
        if (m.type() === "error" && !IGNORED.some((re) => re.test(m.text()))) problems.push(`console: ${m.text()}`)
      })
      await signIn(page)
      await page.goto(screen.url)
      await hydrated(page)
      await expect(page.getByRole("heading", { name: screen.ready }).first()).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      expect(overflow, "horizontal overflow in px").toBeLessThanOrEqual(1)
      expect(problems).toEqual([])
    })
  }
})
