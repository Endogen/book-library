import type { Page } from "@playwright/test"
import { headerDrift, opacityRebounds, startFrameProbe, stopFrameProbe } from "./support/frame-probe"
import { animationsIdle } from "./support/settle"
import { expect, test } from "./support/test"

/**
 * Page chrome: the scrollbar must not move the layout, must look like the rest of the app, and popups must open and
 * close without a flash. Playwright hides scrollbars in headless Chromium by default; they are put back here because
 * that is what a desktop browser shows (phones and iPads use overlay bars and cannot shift anything).
 */
test.use({ launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] } })

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")
const isPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 640

const bookButton = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("button").first()

async function openPreview(page: Page) {
  await page.goto("/")
  await hydrated(page)
  await bookButton(page).click()
  await expect(page.getByRole("dialog")).toBeVisible()
}

const headerBox = (page: Page) =>
  page.evaluate(() => {
    const r = document.querySelector("header")!.getBoundingClientRect()
    const brand = document.querySelector("header a")!.getBoundingClientRect()
    return { x: r.x, width: r.width, brandX: brand.x }
  })

test.describe("scrollbar does not move the layout", () => {
  test("top bar has the same x and width on every page, tall or short", async ({ page, mock }) => {
    mock.session.authed = true
    const seen: { path: string; scrolls: boolean; box: Awaited<ReturnType<typeof headerBox>> }[] = []
    for (const path of ["/", "/analytics", "/settings", "/settings?tab=data", "/add"]) {
      await page.goto(path)
      await hydrated(page)
      await animationsIdle(page)
      const scrolls = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)
      seen.push({ path, scrolls, box: await headerBox(page) })
    }
    const first = seen[0].box
    for (const s of seen) {
      expect(s.box.x, `${s.path} header x`).toBe(first.x)
      expect(s.box.width, `${s.path} header width`).toBe(first.width)
      expect(s.box.brandX, `${s.path} brand x`).toBe(first.brandX)
    }
  })

  test("the same page lays out identically with and without a vertical scrollbar", async ({ page, mock }) => {
    void mock
    const vp = page.viewportSize()!
    await page.goto("/settings")
    await hydrated(page)
    const boxes = []
    for (const height of [4000, 420, 4000]) {
      await page.setViewportSize({ width: vp.width, height })
      await animationsIdle(page)
      const scrolls = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight)
      boxes.push({ scrolls, ...(await headerBox(page)) })
    }
    expect(boxes.some((b) => b.scrolls), "one state must scroll").toBe(true)
    expect(boxes.some((b) => !b.scrolls), "one state must not scroll").toBe(true)
    for (const b of boxes) {
      expect(b.x).toBe(boxes[0].x)
      expect(b.width).toBe(boxes[0].width)
      expect(b.brandX).toBe(boxes[0].brandX)
    }
  })

  test("opening and closing a modal (which locks body scroll) never shifts the page", async ({ page, mock }) => {
    void mock
    await openPreview(page)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await animationsIdle(page)
    const before = await headerBox(page)
    await startFrameProbe(page)
    await bookButton(page).click()
    await expect(page.getByRole("dialog")).toBeVisible()
    await animationsIdle(page)
    const during = await headerBox(page)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await animationsIdle(page)
    const frames = await stopFrameProbe(page)
    const after = await headerBox(page)
    expect(during).toEqual(before)
    expect(after).toEqual(before)
    expect(headerDrift(frames), "top bar moved during open/close").toEqual({ x: 0, w: 0 })
  })

  test("scroll lock leaves no padding or width hacks behind", async ({ page, mock }) => {
    void mock
    const style = (selector: "body" | "html") => page.locator(selector).evaluate((el) => el.getAttribute("style") ?? "")
    const locked = () => page.evaluate(() => [document.documentElement, document.body].some((el) => /hidden|clip/.test(getComputedStyle(el).overflowY)))
    await openPreview(page)
    // Whichever of <html>/<body> is the viewport's scroller stops scrolling: only then is "no padding on the body" a statement about a locked page.
    await expect.poll(locked, "the page is locked").toBe(true)
    expect(await style("body")).not.toMatch(/padding-right|width:\s*calc\(100vw/)
    await page.keyboard.press("Escape")
    await expect(page.getByRole("dialog")).toBeHidden()
    await expect.poll(locked, "the lock is released").toBe(false)
    expect(await style("html")).not.toMatch(/overflow/)
    await expect.poll(() => style("body"), "nothing is left on the body").toBe("")
  })
})

test.describe("custom scrollbar", () => {
  const rootStyle = (page: Page, pseudo?: string) =>
    page.evaluate((p) => {
      const cs = getComputedStyle(document.documentElement, p ?? null)
      return { gutter: cs.scrollbarGutter, color: cs.scrollbarColor, width: cs.scrollbarWidth, size: cs.width, radius: cs.borderRadius, display: cs.display }
    }, pseudo)

  test("the page reserves the scrollbar gutter, so the bar never shifts anything", async ({ page, mock }) => {
    void mock
    await page.goto("/")
    await hydrated(page)
    expect((await rootStyle(page)).gutter).toBe("stable")
  })

  test("Blink and WebKit draw the square ::-webkit-scrollbar bar; nothing shadows it with the standard properties", async ({ page, mock, browserName, isMobile }) => {
    test.skip(isMobile || browserName !== "chromium", "overlay scrollbars on touch devices; the pseudo-elements only exist on a classic Blink bar")
    void mock
    await page.goto("/")
    await hydrated(page)
    // Chromium 121+ ignores every ::-webkit-scrollbar rule on an element that sets scrollbar-color or scrollbar-width.
    for (const el of ["html", "body"]) {
      const standard = await page.locator(el).evaluate((n) => ({ color: getComputedStyle(n).scrollbarColor, width: getComputedStyle(n).scrollbarWidth }))
      expect(standard, `${el} must leave the standard scrollbar properties on auto`).toEqual({ color: "auto", width: "auto" })
    }
    expect((await rootStyle(page, "::-webkit-scrollbar")).size, "styled bar thickness").toBe("12px")
    expect((await rootStyle(page, "::-webkit-scrollbar-track")).radius, "track corners").toBe("0px")
    expect((await rootStyle(page, "::-webkit-scrollbar-thumb")).radius, "thumb corners").toBe("0px")
    expect((await rootStyle(page, "::-webkit-scrollbar-button")).display, "arrow buttons").toBe("none")
  })

  test("touch devices keep their native overlay bar and only get the brass colour", async ({ page, mock, browserName, hasTouch }) => {
    test.skip(!hasTouch || browserName !== "chromium", "Chromium on a coarse pointer; WebKit has no scrollbar-color")
    void mock
    await page.goto("/")
    await hydrated(page)
    const style = await rootStyle(page)
    expect(style.color, "scrollbar-color is set").not.toBe("auto")
    expect(style.width, "no hidden or thinned bar").toBe("auto")
  })

  test("the standard properties are offered where ::-webkit-scrollbar does not exist (Firefox), as the browser parsed them", async ({ page, mock, browserName }) => {
    test.skip(browserName !== "chromium", "the block is only guaranteed to survive in Blink's CSSOM; the Blink run is the proof")
    void mock
    await page.goto("/")
    await hydrated(page)
    // Firefox cannot be driven here, but its branch is a `@supports not selector(::-webkit-scrollbar)` block: read it back from the live stylesheets.
    const fallback = await page.evaluate(() => {
      const found: string[] = []
      const walk = (rules: CSSRuleList) => {
        for (const rule of rules) {
          if (rule instanceof CSSSupportsRule && /not\s*selector\(\s*::-webkit-scrollbar\s*\)/.test(rule.conditionText)) found.push(...[...rule.cssRules].map((r) => r.cssText))
          else if ("cssRules" in rule) walk((rule as CSSGroupingRule).cssRules)
        }
      }
      for (const sheet of document.styleSheets) {
        try {
          walk(sheet.cssRules)
        } catch {
          // a cross-origin sheet (fonts): not ours
        }
      }
      return found.join(" ")
    })
    expect(fallback).toMatch(/scrollbar-color:/)
    expect(fallback).toMatch(/scrollbar-width:\s*(auto|thin)/)
  })

  for (const theme of ["light", "dark"] as const) {
    test(`desktop scrollbar is a square, quiet bar, ${theme} theme`, async ({ page, mock, browserName, isMobile }, info) => {
      test.skip(isMobile || browserName !== "chromium", "overlay scrollbars on touch devices; pixel check needs a classic Blink bar")
      void mock
      await page.goto("/")
      await hydrated(page)
      await page.evaluate((t) => document.documentElement.classList.toggle("dark", t === "dark"), theme)
      await animationsIdle(page)
      const probe = await page.evaluate(() => ({
        w: window.innerWidth - document.documentElement.clientWidth,
        h: window.innerHeight,
        brass: getComputedStyle(document.documentElement).getPropertyValue("--scrollbar-thumb").trim(),
        thumb: getComputedStyle(document.documentElement, "::-webkit-scrollbar-thumb").backgroundColor,
        radius: getComputedStyle(document.documentElement, "::-webkit-scrollbar-thumb").borderRadius,
      }))
      expect(probe.w, "scrollbar thickness").toBeGreaterThanOrEqual(10)
      expect(probe.radius).toBe("0px")
      const png = await page.screenshot({ clip: { x: (await page.evaluate(() => document.documentElement.clientWidth)), y: 0, width: probe.w, height: probe.h } })
      await info.attach(`scrollbar-${theme}.png`, { body: png, contentType: "image/png" })
      // Decode in the page (no PNG library needed) and read the thumb column.
      // Decode the screenshot in the page (no PNG library needed) and return the pixel grid of the bar.
      const grid = await page.evaluate(async (b64) => {
        const img = new Image()
        img.src = `data:image/png;base64,${b64}`
        await img.decode()
        const c = document.createElement("canvas")
        c.width = img.width
        c.height = img.height
        const g = c.getContext("2d")!
        g.drawImage(img, 0, 0)
        const data = g.getImageData(0, 0, img.width, img.height).data
        return { w: img.width, h: img.height, rgb: Array.from(data).filter((_, i) => i % 4 !== 3) }
      }, png.toString("base64"))
      const at = (x: number, y: number) => [0, 1, 2].map((k) => grid.rgb[(y * grid.w + x) * 3 + k])
      const target = [1, 3, 5].map((i) => parseInt(probe.brass.slice(i, i + 2), 16))
      const isBrass = (x: number, y: number) => at(x, y).every((v, i) => Math.abs(v - target[i]) <= 12)
      // The thumb: find a brass pixel in the middle column, then measure its rectangle.
      const midX = Math.floor(grid.w / 2)
      const ys = Array.from({ length: grid.h }, (_, y) => y).filter((y) => isBrass(midX, y))
      expect(ys.length, "thumb pixels in the scrollbar").toBeGreaterThan(20)
      const midY = ys[Math.floor(ys.length / 2)]
      const xs = Array.from({ length: grid.w }, (_, x) => x).filter((x) => isBrass(x, midY))
      const x0 = Math.min(...xs)
      const x1 = Math.max(...xs)
      const runY = (x: number) => Array.from({ length: grid.h }, (_, y) => y).filter((y) => isBrass(x, y))
      const left = runY(x0)
      const right = runY(x1)
      expect(x1 - x0 + 1, "thumb width in px").toBeGreaterThanOrEqual(5)
      // Square corners: the outermost columns reach as far up and down as the middle one. A rounded thumb would start lower.
      expect(Math.min(...left), "top edge of the left column").toBe(Math.min(...ys))
      expect(Math.max(...left), "bottom edge of the left column").toBe(Math.max(...ys))
      expect(Math.min(...right), "top edge of the right column").toBe(Math.min(...ys))
      expect(Math.max(...right), "bottom edge of the right column").toBe(Math.max(...ys))
    })
  }
})

interface Scenario {
  name: string
  /** Navigate and get everything ready, but do not open the popup yet. */
  prepare: (page: Page) => Promise<void>
  /** The interaction that opens it. */
  open: (page: Page) => Promise<void>
  /** How it is dismissed; the probe samples from just before this call. */
  close: (page: Page) => Promise<void>
  gone: (page: Page) => Promise<void>
  signedIn?: boolean
}

const esc = (page: Page) => page.keyboard.press("Escape")
const anyDialog = (page: Page) => page.getByRole("dialog").or(page.getByRole("alertdialog"))
const dialogGone = (page: Page) => expect(anyDialog(page)).toHaveCount(0)
const collection = async (page: Page) => {
  await page.goto("/")
  await hydrated(page)
}
const openFirstBook = async (page: Page) => {
  await bookButton(page).click()
  await expect(page.getByRole("dialog")).toBeVisible()
}
const closeButton = async (page: Page) => {
  if (isPhone(page)) await page.keyboard.press("Escape")
  else await page.getByRole("dialog").getByRole("button", { name: "Close" }).click()
}
const manageButton = (page: Page) => page.getByRole("button", { name: "Manage dashboards" })

const scenarios: Scenario[] = [
  { name: "book preview, Escape", prepare: collection, open: openFirstBook, close: esc, gone: dialogGone },
  { name: "book preview, close button", prepare: collection, open: openFirstBook, close: closeButton, gone: dialogGone },
  {
    name: "manage dashboards",
    signedIn: true,
    prepare: async (page) => {
      await page.goto("/analytics")
      await hydrated(page)
      // Below lg the rail lives in a sheet behind the "Dashboards" tab; the button only exists once the session is known.
      const tab = page.getByRole("tab", { name: "Dashboards" })
      await expect(manageButton(page).or(tab)).toBeVisible()
      if (!(await manageButton(page).isVisible())) await tab.click()
    },
    open: async (page) => {
      await manageButton(page).click()
      await expect(page.getByRole("dialog", { name: "Manage dashboards" })).toBeVisible()
    },
    close: esc,
    gone: (page) => expect(page.getByRole("dialog", { name: "Manage dashboards" })).toHaveCount(0),
  },
  {
    name: "delete confirmation",
    signedIn: true,
    prepare: async (page) => {
      await collection(page)
      await openFirstBook(page)
    },
    open: async (page) => {
      await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click()
      await expect(page.getByRole("alertdialog")).toBeVisible()
    },
    close: esc,
    gone: (page) => expect(page.getByRole("alertdialog")).toHaveCount(0),
  },
  {
    name: "settings token dialog",
    signedIn: true,
    prepare: async (page) => {
      await page.goto("/settings?tab=api")
      await hydrated(page)
      await page.getByLabel("Token name").fill("probe")
    },
    open: async (page) => {
      await page.getByRole("button", { name: "Create token" }).click()
      await expect(page.getByRole("dialog", { name: "Copy your new token now" })).toBeVisible()
    },
    close: (page) => page.getByRole("dialog").getByRole("button", { name: /copied it|done|close/i }).first().click(),
    gone: (page) => expect(page.getByRole("dialog", { name: "Copy your new token now" })).toHaveCount(0),
  },
  {
    name: "owner menu (dropdown)",
    signedIn: true,
    prepare: collection,
    open: async (page) => {
      await page.getByRole("button", { name: "Owner menu" }).click()
      await expect(page.getByRole("menu")).toBeVisible()
    },
    close: esc,
    gone: (page) => expect(page.getByRole("menu")).toHaveCount(0),
  },
  {
    name: "command palette",
    prepare: collection,
    open: async (page) => {
      await page.keyboard.press("Control+k")
      await expect(page.getByRole("dialog")).toBeVisible()
    },
    close: esc,
    gone: dialogGone,
  },
]

test.describe("popups open and close without flicker", () => {
  for (const s of scenarios) {
    test(`${s.name}: no overlay flash, no layout shift, no scrollbar`, async ({ page, mock }) => {
      mock.session.authed = s.signedIn ?? false
      // Warm run: compiles the route's chunks (dev server) so the sampled window is the interaction itself.
      await s.prepare(page)
      const resting = page.url()
      await s.open(page)
      await animationsIdle(page)
      await s.close(page)
      await s.gone(page)
      await expect(page, "the host's own URL update (router.back) lands just after the exit finishes").toHaveURL(resting)

      await s.prepare(page)
      await startFrameProbe(page)
      await s.open(page)
      await animationsIdle(page)
      const opening = await stopFrameProbe(page)

      await startFrameProbe(page)
      await s.close(page)
      await s.gone(page)
      await animationsIdle(page)
      const closing = await stopFrameProbe(page)

      expect(closing.some((f) => Object.keys(f.closing).length > 0), "an exit animation was visible (not cut off in one frame)").toBe(true)
      expect(opacityRebounds(closing), "an element became opaque again while closing").toEqual([])
      expect(headerDrift(closing), "top bar moved while closing").toEqual({ x: 0, w: 0 })
      expect(opening.flatMap((f) => f.hbars), "horizontal scrollbar while opening").toEqual([])
      expect(opening.filter((f) => f.docOverflowX > 0), "document overflowed sideways while opening").toEqual([])
    })
  }
})
