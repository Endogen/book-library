import type { Page } from "@playwright/test"
import { bigLibraryURL } from "./support/big-library"
import { nextFrames } from "./support/settle"
import { expect, test } from "./support/test"

/**
 * Covers must never be left blank. The smart rails show one book in several rails; two covers sharing a shared-element
 * (layoutId) made motion cross-fade them into each other and leave the later ones at opacity 0 (art gone, badges and text
 * still there). The same component draws shelf boards and list thumbnails, so every view is scanned.
 */
test.use({ baseURL: bigLibraryURL() })

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

async function open(page: Page, view: "library" | "shelf" | "list", settings: Record<string, string> = {}) {
  await page.addInitScript((s) => Object.entries(s).forEach(([k, v]) => window.localStorage.setItem(k, v)), settings)
  await page.goto(`/?view=${view}`)
  await hydrated(page)
}

/**
 * Covers whose art is hidden or missing. Any mounted image that has loaded must be visible (own opacity times every
 * ancestor's); one on screen must also have loaded (not be broken or still pending after the page settled).
 */
const blankCovers = (page: Page) =>
  page.evaluate(() => {
    const effectiveOpacity = (img: Element) => {
      let opacity = 1
      for (let n: Element | null = img; n && n !== document.body; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity)
      return opacity
    }
    const onScreen = (img: Element) => {
      const r = img.getBoundingClientRect()
      return r.bottom >= 0 && r.top <= innerHeight && r.right >= 0 && r.left <= innerWidth
    }
    const problem = (img: HTMLImageElement) => {
      const loaded = img.complete && img.naturalWidth > 0
      const opacity = effectiveOpacity(img)
      if ((loaded && opacity < 0.99) || (onScreen(img) && !loaded)) return `${img.alt || img.title}: complete=${img.complete} width=${img.naturalWidth} opacity=${opacity}`
      return null
    }
    const covers = document.querySelectorAll<HTMLImageElement>("[data-poster] img[sizes], [data-shelf-book] img[sizes], [data-list-row] img[sizes], [role=list] img[sizes]")
    return [...covers].map(problem).filter((p): p is string => p !== null)
  })

/** Slows Chromium's CPU 4x (as a busy phone would be); other engines run at full speed. */
async function throttle(page: Page, browserName: string) {
  if (browserName !== "chromium") return
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 })
}

/**
 * Down the page in big jumps, then sideways along every rail. The pace is a handful of rendered frames per jump (not a
 * clock time, so a throttled CPU gets the same amount of rendering between jumps); the caller then polls until it settles.
 */
async function wander(page: Page) {
  for (let i = 0; i < 14; i++) {
    await page.evaluate((y) => window.scrollTo(0, y), i * 450)
    await nextFrames(page, 6)
  }
  for (let i = 0; i < 6; i++) {
    await page.evaluate(() => document.querySelectorAll(".cx-rail-scroller").forEach((s) => (s.scrollLeft += 700)))
    await nextFrames(page, 4)
  }
}

test.describe("covers stay visible", () => {
  test("library, smart rails: every cover on screen shows its art after fast scrolling", async ({ page, browserName }) => {
    await open(page, "library", { "codex.library.layout": "rails" })
    await expect(page.locator("[data-poster]").first()).toBeVisible()
    await throttle(page, browserName)
    await wander(page)
    await expect.poll(() => blankCovers(page), { timeout: 15_000 }).toEqual([])
  })

  test("library, grid: the same after fast scrolling", async ({ page, browserName }) => {
    await open(page, "library", { "codex.library.layout": "grid", "codex.library.density": "s" })
    await expect(page.locator("[data-poster]").first()).toBeVisible()
    await throttle(page, browserName)
    await wander(page)
    await expect.poll(() => blankCovers(page), { timeout: 15_000 }).toEqual([])
  })

  test("a book shown in two rails has a visible cover in both", async ({ page }) => {
    await open(page, "library", { "codex.library.layout": "rails" })
    await expect(page.locator("[data-poster]").first()).toBeVisible()
    // find a book mounted twice (curated rails repeat books)
    const twice = await page.evaluate(() => {
      const seen = new Map<string, number>()
      for (const p of document.querySelectorAll<HTMLElement>("[data-poster]")) seen.set(p.dataset.id!, (seen.get(p.dataset.id!) ?? 0) + 1)
      return [...seen].filter(([, n]) => n > 1).map(([id]) => id)
    })
    expect(twice.length, "books mounted in more than one rail").toBeGreaterThan(0)
    await expect.poll(() => blankCovers(page), { timeout: 15_000 }).toEqual([])
  })

  test("shelf boards and list thumbnails show their art too", async ({ page }) => {
    await open(page, "shelf")
    await expect(page.locator("[data-shelf-book]").first()).toBeVisible()
    await wander(page)
    await expect.poll(() => blankCovers(page), { timeout: 15_000 }).toEqual([])
    await page.getByRole("group", { name: "Collection view" }).getByRole("button", { name: "List view" }).click()
    await expect(page.locator("[data-list-row]").or(page.getByRole("list", { name: "Books" }).getByRole("listitem")).first()).toBeVisible()
    await expect.poll(() => blankCovers(page), { timeout: 15_000 }).toEqual([])
  })
})

test.describe("a cover that fails to load", () => {
  test("is retried, and shows the typographic cover when it keeps failing", async ({ page, hasTouch }) => {
    test.skip(hasTouch, "same component on every device; one run is enough")
    await open(page, "library", { "codex.library.layout": "grid" })
    const poster = page.locator("[data-poster]:has(img[sizes])").first()
    await expect(poster).toBeVisible()
    const id = (await poster.getAttribute("data-id"))!
    const coverId = await page.evaluate((bookId) => document.querySelector(`[data-id="${bookId}"] img[sizes]`)?.getAttribute("src")?.match(/images\/([^?]+)/)?.[1] ?? null, id)
    expect(coverId).not.toBeNull()
    let requests = 0
    await page.route(`**/api/v1/images/${coverId}*`, (route) => {
      requests++
      return route.abort("failed")
    })
    await page.reload()
    await hydrated(page)
    const same = page.locator(`[data-poster][data-id="${id}"]`)
    await expect(same).toBeVisible()
    await expect(same.locator("img[sizes]")).toHaveCount(0, { timeout: 15_000 })
    expect(requests, "the thumbnail was tried again before giving up").toBeGreaterThan(2)
    await expect(same.locator(".cx-front")).toContainText(/\S/)
  })

  test("recovers when the backend only failed for a moment", async ({ page, hasTouch }) => {
    test.skip(hasTouch, "same component on every device; one run is enough")
    await open(page, "library", { "codex.library.layout": "grid" })
    const poster = page.locator("[data-poster]:has(img[sizes])").nth(1)
    await expect(poster).toBeVisible()
    const id = (await poster.getAttribute("data-id"))!
    const coverId = await page.evaluate((bookId) => document.querySelector(`[data-id="${bookId}"] img[sizes]`)?.getAttribute("src")?.match(/images\/([^?]+)/)?.[1] ?? null, id)
    expect(coverId).not.toBeNull()
    let failures = 0
    await page.route(`**/api/v1/images/${coverId}*`, (route) => {
      // the first 360px request and its srcset siblings fail once
      if (failures < 2 && !/w=24(&|$)/.test(route.request().url())) {
        failures++
        return route.fulfill({ status: 503, body: "busy" })
      }
      return route.fallback()
    })
    await page.reload()
    await hydrated(page)
    const same = page.locator(`[data-poster][data-id="${id}"]`)
    await expect(same).toBeVisible()
    await expect.poll(() => page.evaluate((bookId) => {
      const img = document.querySelector<HTMLImageElement>(`[data-id="${bookId}"] img[sizes]`)
      return !!img && img.complete && img.naturalWidth > 0 && getComputedStyle(img).opacity === "1"
    }, id), { timeout: 15_000 }).toBe(true)
  })
})
