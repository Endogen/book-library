import type { Locator, Page } from "@playwright/test"
import { bigLibraryURL } from "./support/big-library"
import { animationsIdle, nextFrames, restingBox } from "./support/settle"
import { expect, test } from "./support/test"

/**
 * The 3D parts of the collection views: the shelf's cover and back boards (a real scene with the vanishing
 * point at the middle of the shelf) and the selection ring/badge, which must travel with the book.
 * Needs a library big enough to fill a shelf, so every test serves 64 generated books to the browser.
 */
test.use({ baseURL: bigLibraryURL() })

const hydrated = (page: Page) => expect(page.locator("html")).toHaveAttribute("data-hydrated", "true")

/** Opens a view with 64 books (served by the second app + mock, see support/big-library.ts). */
async function openView(page: Page, view: "shelf" | "library") {
  await page.goto(`/?view=${view}`)
  await hydrated(page)
  const target = view === "shelf" ? "[data-shelf-book]" : "[data-poster]"
  await expect(page.locator(target).first()).toBeVisible()
  await page.getByRole("button", { name: /^Sort:/ }).click()
  await page.getByRole("menuitemradio", { name: "Title A–Z" }).click()
  await expect(page).toHaveURL(/sort=title/)
  await page.keyboard.press("Escape") // radio items keep the menu open
  await expect(page.getByRole("menu")).toBeHidden()
  await expect(page.getByTestId("result-announcer")).toHaveText(/^64 books/) // the result count, announced for assistive tech
  await expect.poll(() => page.locator(target).count()).toBeGreaterThan(5)
  await page.mouse.move(2, 2)
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

test.describe("shelf: cover and back boards", () => {
  test("books left of the middle show their cover board, books right of it their back board, the middle shows neither", async ({ page }) => {
    await openView(page, "shelf")
    const scene = await page.evaluate(() => {
      const shelf = document.querySelector(".cx-shelf")!.getBoundingClientRect()
      const centre = shelf.x + shelf.width / 2
      const box = (el: Element | null) => {
        if (!el) return null
        const r = el.getBoundingClientRect()
        return { x: r.x, w: r.width }
      }
      return {
        centre,
        books: [...document.querySelectorAll<HTMLElement>("[data-shelf-book]")]
          .filter((b) => b.getBoundingClientRect().bottom > 0 && b.getBoundingClientRect().top < innerHeight)
          .map((b) => {
            const r = b.getBoundingClientRect()
            return {
              left: r.left,
              right: r.right,
              cover: box(b.querySelector('[data-face="cover"]')),
              back: box(b.querySelector('[data-face="back"]')),
            }
          }),
      }
    })
    const farLeft = scene.books.filter((b) => scene.centre - b.right > 60)
    const farRight = scene.books.filter((b) => b.left - scene.centre > 60)
    const middle = scene.books.filter((b) => b.left < scene.centre && b.right > scene.centre)
    expect(farLeft.length).toBeGreaterThan(1)
    expect(farRight.length).toBeGreaterThan(1)
    for (const b of farLeft) {
      expect(b.cover, "cover board element").not.toBeNull()
      expect(b.cover!.w, "rendered width of the cover board").toBeGreaterThanOrEqual(2)
      expect(b.back).toBeNull()
    }
    for (const b of farRight) {
      expect(b.back, "back board element").not.toBeNull()
      expect(b.back!.w, "rendered width of the back board").toBeGreaterThanOrEqual(2)
      expect(b.cover).toBeNull()
    }
    for (const b of middle) {
      expect(b.cover).toBeNull()
      expect(b.back).toBeNull()
    }
    // the farther from the middle, the wider the board shows
    const widths = farLeft.map((b) => ({ d: scene.centre - b.right, w: b.cover!.w })).sort((a, c) => a.d - c.d)
    expect(widths[widths.length - 1].w).toBeGreaterThan(widths[0].w)
  })

  test("there is room for a board between far-out spines, and none wasted in the middle", async ({ page }) => {
    await openView(page, "shelf")
    const gaps = await page.evaluate(() => {
      const shelf = document.querySelector(".cx-shelf")!.getBoundingClientRect()
      const centre = shelf.x + shelf.width / 2
      const books = [...document.querySelectorAll<HTMLElement>("[data-shelf-book]")].filter((b) => b.getBoundingClientRect().bottom > 0 && b.getBoundingClientRect().top < innerHeight)
      const out: { d: number; gap: number }[] = []
      for (let i = 1; i < books.length; i++) {
        const a = books[i - 1].getBoundingClientRect()
        const b = books[i].getBoundingClientRect()
        if (b.left < a.left) break // the next shelf starts: measure the first one, which is always fully laid out
        out.push({ d: Math.abs((a.right + b.left) / 2 - centre), gap: b.left - a.right })
      }
      return out
    })
    const outer = gaps.filter((g) => g.d > shelfHalf(gaps) * 0.7)
    const inner = gaps.filter((g) => g.d < 60)
    expect(outer.length).toBeGreaterThan(2)
    for (const g of outer) expect(g.gap, "room for the board between two far-out spines").toBeGreaterThanOrEqual(3)
    for (const g of inner) expect(g.gap).toBeLessThanOrEqual(5)
  })

  test("the pulled-out book shows both boards (hover)", async ({ page, hasTouch }) => {
    test.skip(hasTouch, "hover pull-out is for pointers; touch peeks on the first tap (covered in collection-views)")
    await openView(page, "shelf")
    const book = page.locator("[data-shelf-book]").nth(10)
    await book.hover()
    await expect(book.locator("xpath=..")).toHaveAttribute("data-active", "true")
    await expect(book.locator('[data-face="cover"]')).toHaveCount(1)
    await expect(book.locator('[data-face="back"]')).toHaveCount(1)
  })
})

function shelfHalf(gaps: { d: number }[]): number {
  return Math.max(...gaps.map((g) => g.d))
}

/**
 * Records the ring, the book face and the badge on every animation frame while `act` runs. With `ms` > 0 the sampling
 * lasts at least that long AND continues until `act` has finished and the face has stopped moving, so the last frame is
 * the end of the animation however slowly the machine renders it (`ms` 0 is a single frame). With `needActive` the
 * animation only counts as started once the book's `data-active` flag is on (a hover whose pose has not begun yet is
 * motionless too, and would otherwise look like an animation that has already ended).
 */
async function sampleFrames(page: Page, ms: number, act: () => Promise<void>, id: string, faceSelector: string, needActive = false) {
  const run = page.evaluate(
    ([bookId, face, duration, needActive]) =>
      new Promise<{ ring: Box | null; face: Box | null; mark: Box | null }[]>((resolve) => {
        const frames: { ring: Box | null; face: Box | null; mark: Box | null }[] = []
        const t0 = performance.now()
        const w = window as unknown as { __sampleActed?: boolean; __sampleStarted?: boolean }
        w.__sampleActed = false
        w.__sampleStarted = false
        let still = 0
        const faceMoved = (all: { face: Box | null }[]) => {
          const [a, b] = all.slice(-2).map((f) => f.face)
          return !(a && b && ["x", "y", "w", "h"].every((k) => Math.abs(a[k as keyof Box] - b[k as keyof Box]) < 0.01))
        }
        const r = (el: Element | null | undefined): Box | null => {
          if (!el) return null
          const b = el.getBoundingClientRect()
          return { x: b.x, y: b.y, w: b.width, h: b.height }
        }
        const tick = () => {
          const book = document.querySelector(`[data-id="${bookId}"]`)!
          frames.push({ ring: r(book.querySelector("[data-selection-ring]")), face: r(book.querySelector(face as string)), mark: r(book.closest("li, .cx-book")!.querySelector("[data-selection-mark]")) })
          still = faceMoved(frames) ? 0 : still + 1
          const active = !needActive || book.closest("[data-active]")?.getAttribute("data-active") === "true"
          const settled = w.__sampleActed && active && still >= 5
          const elapsed = performance.now() - t0
          const finished = duration === 0 || settled || elapsed > 20_000
          if (elapsed >= (duration as number) && finished) resolve(frames)
          else requestAnimationFrame(tick)
        }
        tick()
        w.__sampleStarted = true // the first frame, the book at rest, is in
      }),
    [id, faceSelector, ms, needActive] as const,
  )
  // The first frame is the "before": the action must not start until it has been taken.
  await page.waitForFunction(() => (window as unknown as { __sampleStarted?: boolean }).__sampleStarted === true)
  await act()
  await page.evaluate(() => ((window as unknown as { __sampleActed: boolean }).__sampleActed = true))
  return run
}

/** The book has let go of its click-time pose. The pose is eased in JS, which `animationsIdle` cannot see, so its face is also watched until it stops moving. */
async function poseAtRest(page: Page, book: Locator) {
  await animationsIdle(page)
  await restingBox(book.locator('.cx-front, [data-face="spine"]').first(), 0.01)
}

/** The bulk bar floats over the bottom of the window while selecting; a forced click must not land on it, so bring the book to the middle. */
const scrollToMiddle = (target: Locator) => target.evaluate((el) => el.scrollIntoView({ block: "center" }))

async function selectBook(page: Page, target: Locator) {
  await page.getByRole("button", { name: /^Select/ }).click()
  await scrollToMiddle(target)
  await target.click({ force: true })
  await expect(target).toHaveAttribute("aria-pressed", "true")
  await page.mouse.move(2, 2)
  await poseAtRest(page, target)
}

function expectSameBox(a: Box | null, b: Box | null, label: string) {
  expect(a, `${label}: ring element`).not.toBeNull()
  expect(b, `${label}: book element`).not.toBeNull()
  for (const k of ["x", "y", "w", "h"] as const) expect(Math.abs(a![k] - b![k]), `${label}: ${k} differs by ${Math.abs(a![k] - b![k]).toFixed(2)}px`).toBeLessThanOrEqual(1)
}

test.describe("selection outline follows the book", () => {
  test("library: the ring has the poster's box on every frame of the hover animation, and the check badge stays on its corner", async ({ page, hasTouch }) => {
    await openView(page, "library")
    const poster = page.locator("[data-poster]").nth(2)
    const id = (await poster.getAttribute("data-id"))!
    await selectBook(page, poster)
    const frames = await sampleFrames(page, 500, async () => poster.hover(), id, ".cx-front", !hasTouch)
    expect(frames.length).toBeGreaterThan(5)
    const rest = frames[0]
    frames.forEach((f, i) => expectSameBox(f.ring, f.face, `library frame ${i}`))
    // the badge keeps its place on the cover corner (6px in) while the poster lifts, scales and tilts
    for (const [i, f] of frames.entries()) {
      expect(f.mark, `badge, frame ${i}`).not.toBeNull()
      const dx = f.mark!.x - f.face!.x
      const dy = f.mark!.y - f.face!.y
      expect(dx, `badge x offset, frame ${i}`).toBeGreaterThan(2)
      expect(dx, `badge x offset, frame ${i}`).toBeLessThan(11)
      expect(dy, `badge y offset, frame ${i}`).toBeGreaterThan(2)
      expect(dy, `badge y offset, frame ${i}`).toBeLessThan(11)
    }
    // the poster did move (the sampling caught the animation, not a still frame)
    const last = frames[frames.length - 1]
    if (!hasTouch) expect(Math.abs(last.face!.y - rest.face!.y) + Math.abs(last.face!.w - rest.face!.w)).toBeGreaterThan(2)
  })

  test("shelf: the ring has the spine's box on every frame of the pull-out, and the check badge stays above the book", async ({ page, hasTouch }) => {
    test.skip(hasTouch, "the pull-out is driven by a pointer")
    await openView(page, "shelf")
    const book = page.locator("[data-shelf-book]").nth(8)
    const id = (await book.getAttribute("data-id"))!
    await selectBook(page, book)
    const frames = await sampleFrames(page, 500, async () => book.hover(), id, '[data-face="spine"]', true)
    expect(frames.length).toBeGreaterThan(5)
    frames.forEach((f, i) => expectSameBox(f.ring, f.face, `shelf frame ${i}`))
    const rest = frames[0]
    const last = frames[frames.length - 1]
    expect(Math.abs(last.face!.x - rest.face!.x) + Math.abs(last.face!.w - rest.face!.w) + Math.abs(last.face!.h - rest.face!.h), "the book was pulled out").toBeGreaterThan(8)
    // the badge sits a fixed distance above the (moving) spine
    const above = (f: (typeof frames)[number]) => f.face!.y - (f.mark!.y + f.mark!.h)
    for (const [i, f] of frames.entries()) expect(Math.abs(above(f) - above(rest)), `badge to spine gap, frame ${i}`).toBeLessThanOrEqual(6)
  })

  test("shelf: a selected leaning book keeps its ring on the spine", async ({ page }) => {
    await openView(page, "shelf")
    // the last book of a group may lean: shelve by category to get many group ends
    await page.getByRole("radio", { name: "Category" }).click()
    // selection mode first: clicking its toolbar button later would scroll the page back up and unmount the shelf below
    await page.getByRole("button", { name: /^Select/ }).click()
    const lean = page.locator("[data-shelf-book][data-lean]").first()
    // shelves are virtualised: walk down the page until a leaning book is mounted
    await expect(async () => {
      if ((await lean.count()) === 0) await page.mouse.wheel(0, 500)
      await expect(lean).toBeAttached({ timeout: 800 })
    }).toPass({ timeout: 30_000 })
    const id = (await lean.getAttribute("data-id"))!
    const book = page.locator(`[data-shelf-book][data-id="${id}"]`)
    await scrollToMiddle(book)
    await book.click({ force: true })
    await expect(book).toHaveAttribute("aria-pressed", "true")
    await page.mouse.move(2, 2)
    await poseAtRest(page, book)
    const [f] = await sampleFrames(page, 0, async () => {}, id, '[data-face="spine"]')
    expectSameBox(f.ring, f.face, "leaning book")
  })

  test("shelf: a selected book that is not hovered has the ring on its spine too", async ({ page }) => {
    await openView(page, "shelf")
    const book = page.locator("[data-shelf-book]").nth(3)
    const id = (await book.getAttribute("data-id"))!
    await selectBook(page, book)
    const [f] = await sampleFrames(page, 0, async () => {}, id, '[data-face="spine"]')
    expectSameBox(f.ring, f.face, "resting selected book")
  })
})

/**
 * Geometry of every resting book on the shelf, measured in the page: the boards beside the spines, the top faces and the
 * bookends. A resting board or top face is a flat element laid over its quad and clipped to it (`data-quad` holds the quad's
 * corners in the element's own coordinates), so its corners are probed where the browser draws them rather than read off
 * its bounding box. Returns the problems it found plus the ids of the books it looked at. (One function because Playwright
 * serialises it into the page; the checks are small inner functions.)
 */
function inspectShelf() {
  const problems: string[] = []
  const seen: string[] = []
  const shelf = document.querySelector(".cx-shelf")!.getBoundingClientRect()
  const centre = shelf.x + shelf.width / 2
  /** How much of its depth a resting book shows sideways per px from the middle: depth / (perspective + depth) for the deepest resting box (120 px at 2000). */
  const REACH = 120 / 2120

  /** Bounding box of a face's drawn corners. */
  const extent = (face: HTMLElement) => {
    const local = face.dataset.quad ? face.dataset.quad.split(" ").map((p) => p.split(",").map(Number)) : [[0, 0], [face.offsetWidth, face.offsetHeight]]
    const pts = local.map(([x, y]) => {
      const probe = document.createElement("i")
      probe.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:0;height:0`
      face.appendChild(probe)
      const r = probe.getBoundingClientRect()
      probe.remove()
      return r
    })
    const xs = pts.map((r) => r.x)
    const ys = pts.map((r) => r.y)
    return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys), width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) }
  }
  type Extent = ReturnType<typeof extent>

  const checkBoardBox = (name: string, r: Extent, side: string | undefined, spine: DOMRect, distance: number) => {
    if (r.width > REACH * distance + 1.5) problems.push(`${name}: board ${r.width.toFixed(1)}px wide ${distance.toFixed(0)}px from the middle (a slab, deeper than a resting book)`)
    if (side === "cover" && r.left < spine.right - 0.75) problems.push(`${name}: cover board starts inside the spine (${(spine.right - r.left).toFixed(1)}px)`)
    if (side === "back" && r.right > spine.left + 0.75) problems.push(`${name}: back board overlaps the spine (${(r.right - spine.left).toFixed(1)}px)`)
    if (r.top < spine.top - 0.06 * spine.height - 2) problems.push(`${name}: board rises ${(spine.top - r.top).toFixed(0)}px above the spine`)
  }

  const checkBoard = (name: string, board: HTMLElement, spine: DOMRect, left: boolean, lean: boolean, distance: number) => {
    const r = extent(board)
    const side = board.dataset.face
    if (side !== (left ? "cover" : "back")) problems.push(`${name}: ${side} board on the ${left ? "left" : "right"} half`)
    if (r.height > spine.height * 1.06 + 2) problems.push(`${name}: board ${r.height.toFixed(0)}px tall next to a ${spine.height.toFixed(0)}px spine`)
    // a leaning book is rotated: its boxes say nothing about the board's place
    if (!lean) checkBoardBox(name, r, side, spine, distance)
  }

  const checkTop = (name: string, top: HTMLElement, spine: DOMRect, distance: number) => {
    const t = extent(top)
    if (t.height > spine.height * 0.07 + 4) problems.push(`${name}: top face ${t.height.toFixed(0)}px tall`)
    if (t.width > spine.width + REACH * distance + 1.5) problems.push(`${name}: top face reaches ${(t.width - spine.width).toFixed(0)}px sideways`)
  }

  const checkBook = (btn: HTMLElement) => {
    const name = (btn.getAttribute("aria-label") ?? btn.dataset.id!).slice(0, 28)
    const spine = btn.querySelector('[data-face="spine"]')!.getBoundingClientRect()
    const board = btn.querySelector<HTMLElement>('[data-face="cover"], [data-face="back"]')
    const lean = btn.hasAttribute("data-lean")
    const left = spine.right <= centre
    const straddles = spine.left < centre && spine.right > centre
    const distance = left ? centre - spine.right : spine.left - centre
    if (board && straddles) problems.push(`${name}: a board on a book the middle of the shelf passes through`)
    else if (board) checkBoard(name, board, spine, left, lean, distance)
    else if (!straddles) problems.push(`${name}: no ${left ? "cover" : "back"} board ${distance.toFixed(0)}px from the middle`)
    checkTopOf(name, btn, spine, lean, distance)
  }

  const checkTopOf = (name: string, btn: HTMLElement, spine: DOMRect, lean: boolean, distance: number) => {
    const top = btn.querySelector<HTMLElement>('[data-face="top"]')
    if (!top) problems.push(`${name}: no top face`)
    else if (!lean) checkTop(name, top, spine, distance)
  }

  // a leaning last book rests against its bookend's top corner
  const checkBookend = (bay: Element) => {
    const stand = bay.querySelector<HTMLElement>(".cx-bookend")
    const lean = bay.querySelector<HTMLElement>("[data-shelf-book][data-lean]")
    if (!stand || !lean) return
    const b = lean.getBoundingClientRect()
    const m = new DOMMatrix(getComputedStyle(lean.querySelector(".cx-box")!).transform)
    const s = stand.getBoundingClientRect()
    const gap = s.left - (b.right + (b.bottom - s.top) * Math.tan(Math.atan2(m.b, m.a)))
    if (gap < -2 || gap > 6) problems.push(`bookend is ${gap.toFixed(1)}px from the leaning book`)
  }

  for (const btn of document.querySelectorAll<HTMLElement>("[data-shelf-book]")) {
    seen.push(btn.dataset.id!)
    if (btn.closest(".cx-book")?.getAttribute("data-active") !== "true") checkBook(btn)
  }
  document.querySelectorAll(".cx-bay").forEach(checkBookend)
  return { problems, seen }
}

test.describe("shelf: every resting book is drawn sanely", () => {
  for (const group of ["none", "author", "category", "series", "status"] as const) {
    test(`all 64 books, shelved by ${group}: boards beside the spines, none taller than the spine, front board left and back board right`, async ({ page }) => {
      test.setTimeout(120_000)
      await page.addInitScript((g) => window.localStorage.setItem("codex.shelf.group", JSON.stringify(g)), group)
      await page.goto("/?view=shelf")
      await hydrated(page)
      await expect(page.locator("[data-shelf-book]").first()).toBeVisible()
      // the page holds 60 books and fetches the rest when its end scrolls into view: go there first, so the walk below sees all 64 (the first page is 60)
      await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
      await expect(page.getByText(/· showing \d+/)).toHaveCount(0) // the toolbar says "64 books · showing 60" until the last page is in
      await page.evaluate(() => window.scrollTo(0, 0))
      await page.mouse.move(2, 2)
      const seen = new Set<string>()
      const problems = new Set<string>()
      const height = await page.evaluate(() => document.documentElement.scrollHeight)
      // shelves are virtualised: walk down the page and look at everything that is mounted on the way
      for (let y = 0; y <= height; y += 350) {
        await page.evaluate((to) => window.scrollTo(0, to), y)
        await nextFrames(page, 3) // the scroll event reaches the virtualiser, which renders the rows now in view
        const found = await page.evaluate(inspectShelf)
        found.seen.forEach((id) => seen.add(id))
        found.problems.forEach((p) => problems.add(p))
      }
      expect([...problems]).toEqual([])
      expect(seen.size, "books looked at").toBe(64)
    })
  }
})

test.describe("library view: the badges travel with the cover", () => {
  test.skip(({ isMobile, hasTouch }) => isMobile || hasTouch, "hover lift is a pointer effect")

  test("the reading ribbon on the right lifts together with the cover, like the gem on the left", async ({ page }) => {
    await openView(page, "library")
    // Books that are neither read nor without a status carry a ribbon.
    const poster = page.locator("[data-poster]:has(.cx-ribbon > *)").first()
    await poster.scrollIntoViewIfNeeded()
    const offset = () =>
      poster.evaluate((el) => {
        const front = el.querySelector(".cx-front")!.getBoundingClientRect()
        const ribbon = el.querySelector(".cx-ribbon > *")!.getBoundingClientRect()
        return { frontTop: front.top, ribbonTop: ribbon.top }
      })
    const before = await offset()
    await poster.hover({ position: { x: 20, y: 60 } })
    await expect.poll(async () => before.frontTop - (await offset()).frontTop, "the cover starts to lift").toBeGreaterThan(2)
    await animationsIdle(page)
    const after = await offset()
    expect(before.frontTop - after.frontTop, "the cover lifts").toBeGreaterThan(2)
    expect(before.frontTop - after.frontTop - (before.ribbonTop - after.ribbonTop), "the ribbon lifts by the same amount").toBeCloseTo(0, 0)
  })
})

test.describe("shelf: loading the last page", () => {
  test("the toolbar losing its 'showing 60' line moves the shelf without any console error (no render loop)", async ({ page, problems }) => {
    await page.goto("/?view=shelf")
    await hydrated(page)
    await expect(page.locator("[data-shelf-book]").first()).toBeVisible()
    await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
    await expect(page.getByText(/· showing \d+/)).toHaveCount(0) // the last page is in and the toolbar is one line shorter
    await nextFrames(page, 150) // a render loop would still be spinning (and logging React's depth warning) here
    expect(problems).toEqual([])
  })
})
