import type { Page } from "@playwright/test"
import { decodePng } from "./png"

/**
 * Measures a shelf book's faces as the browser draws them. Every face element (`[data-face]`) gets four zero-size probes
 * at its corners (its `data-quad` when it is a flat, clipped quad; its own box corners when it is a 3D plane); their
 * client rects are where the browser put those corners after every transform and perspective on the way. Nothing here
 * reuses the app's geometry: it is what the page shows.
 */

export type Pt = [number, number]
export type FaceName = "spine" | "top" | "cover" | "back"

export interface Measured {
  faces: Partial<Record<FaceName, Pt[]>>
  solid: boolean
  /** z-index of the book and of its neighbours on the shelf (left, right; null at a row end). */
  z: { self: number; left: number | null; right: number | null }
}

/** Box corner of each face corner (corner order: the element's top-left, top-right, bottom-right, bottom-left). Written out independently of the app. */
const CORNER_OF: Record<FaceName, string[]> = {
  spine: ["front-top-left", "front-top-right", "front-bottom-right", "front-bottom-left"],
  top: ["back-top-left", "back-top-right", "front-top-right", "front-top-left"],
  cover: ["front-top-right", "back-top-right", "back-bottom-right", "front-bottom-right"],
  back: ["back-top-left", "front-top-left", "front-bottom-left", "back-bottom-left"],
}

export function measureBook(page: Page, id: string): Promise<Measured> {
  return page.evaluate((bookId) => {
    const btn = document.querySelector<HTMLElement>(`[data-shelf-book][data-id="${bookId}"]`)!
    const faces: Record<string, [number, number][]> = {}
    for (const el of btn.querySelectorAll<HTMLElement>("[data-face]")) {
      const quad = el.dataset.quad
      const local = quad
        ? quad.split(" ").map((p) => p.split(",").map(Number))
        : [
            [0, 0],
            [el.offsetWidth, 0],
            [el.offsetWidth, el.offsetHeight],
            [0, el.offsetHeight],
          ]
      faces[el.dataset.face!] = local.map(([x, y]) => {
        const probe = document.createElement("i")
        probe.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:0;height:0;padding:0;border:0;margin:0`
        el.appendChild(probe)
        const r = probe.getBoundingClientRect()
        probe.remove()
        return [r.x, r.y]
      })
    }
    const book = btn.closest<HTMLElement>(".cx-book")!
    const zOf = (el: Element | null) => (el?.classList.contains("cx-book") ? Number(getComputedStyle(el).zIndex) : null)
    return {
      faces,
      solid: btn.querySelector(".cx-faces")?.getAttribute("data-solid") === "true",
      z: { self: Number(getComputedStyle(book).zIndex), left: zOf(book.previousElementSibling), right: zOf(book.nextElementSibling) },
    }
  }, id)
}

/** Box corners that two faces draw in different places (more than `tolerance` px apart). */
export function seams(m: Measured, tolerance = 0.6): string[] {
  const at = new Map<string, { face: string; p: Pt }[]>()
  for (const [face, pts] of Object.entries(m.faces) as [FaceName, Pt[]][]) pts.forEach((p, i) => at.set(CORNER_OF[face][i], [...(at.get(CORNER_OF[face][i]) ?? []), { face, p }]))
  const out: string[] = []
  for (const [corner, list] of at)
    for (const a of list)
      for (const b of list) {
        const d = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1])
        if (a.face < b.face && d > tolerance) out.push(`${corner}: ${a.face} and ${b.face} are ${d.toFixed(2)}px apart`)
      }
  return out
}

/** Largest distance any face corner moved between two measurements of the same faces. */
export function largestMove(a: Measured, b: Measured): number {
  let worst = 0
  for (const face of Object.keys(a.faces) as FaceName[]) {
    const pa = a.faces[face]
    const pb = b.faces[face]
    if (pa && pb) pa.forEach((p, i) => (worst = Math.max(worst, Math.hypot(p[0] - pb[i][0], p[1] - pb[i][1]))))
  }
  return worst
}

/** Convex hull of every measured corner: the outline of the whole box on screen. */
export function outline(m: Measured): Pt[] {
  const pts = Object.values(m.faces).flat().sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const turn = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Pt[]) => {
    const h: Pt[] = []
    for (const p of list) {
      while (h.length >= 2 && turn(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop()
      h.push(p)
    }
    return h.slice(0, -1)
  }
  return [...half(pts), ...half([...pts].reverse())]
}

/** Distance from `p` into the convex polygon (negative outside). */
function depthInside(poly: Pt[], p: Pt): number {
  let inside = Infinity
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (len < 1e-6) return
    inside = Math.min(inside, ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0])) / len)
  })
  return inside
}

/** Paints the back panel a colour no book uses and drops the shadows over it, so a hole in a book is a pixel of that colour. */
export async function showHoles(page: Page) {
  await page.addStyleTag({
    content: `.cx-back { background: #ff00ff !important; box-shadow: none !important }
      .cx-glow, .cx-books::after, .cx-book::before { display: none !important }`,
  })
}

/**
 * Pixels of the back panel showing through the book's outline (shrunk by `inset` px, past the anti-aliased rim): each
 * one is a hole between faces. Needs `showHoles` first and a still frame (a paused clock).
 */
export async function holes(page: Page, m: Measured, inset = 1.25): Promise<Pt[]> {
  const poly = outline(m)
  const xs = poly.map((p) => p[0])
  const ys = poly.map((p) => p[1])
  const clip = { x: Math.floor(Math.min(...xs)) - 1, y: Math.floor(Math.min(...ys)) - 1, width: 0, height: 0 }
  clip.width = Math.ceil(Math.max(...xs)) + 1 - clip.x
  clip.height = Math.ceil(Math.max(...ys)) + 1 - clip.y
  const img = decodePng(await page.screenshot({ clip, scale: "css", animations: "allow", caret: "initial" }))
  const found: Pt[] = []
  for (let y = 0; y < img.height; y++)
    for (let x = 0; x < img.width; x++) {
      const p: Pt = [clip.x + x + 0.5, clip.y + y + 0.5]
      if (depthInside(poly, p) < inset) continue
      const i = (y * img.width + x) * 4
      const [r, g, b] = [img.data[i], img.data[i + 1], img.data[i + 2]]
      if (r > 170 && b > 170 && g < 110) found.push(p)
    }
  return found
}
