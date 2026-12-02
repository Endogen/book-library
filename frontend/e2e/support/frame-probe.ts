import type { Page } from "@playwright/test"

/**
 * A requestAnimationFrame sampler that lives in the page. It records, on EVERY frame, the things that make a popup look
 * wrong while it opens or closes: the top bar's box (layout shift), scroll position, every overlay/popup that is
 * animating out (opacity, to catch one that snaps back to opaque before it is removed), and every scrollable box inside
 * an open dialog that shows a scrollbar (the horizontal bar that used to flash during the entrance).
 */
export interface Frame {
  t: number
  header: { x: number; w: number } | null
  docClientWidth: number
  scrollY: number
  /** Animating-out elements: stable id -> opacity. */
  closing: Record<string, number>
  /** Elements that were open last frame and are gone now, with no exit state sampled in between. */
  vanished: string[]
  /** Boxes in the open dialog whose content is wider than the box and that draw a bar for it (px of bar thickness). */
  hbars: { el: string; scrollWidth: number; clientWidth: number; overflowX: string; barPx: number }[]
  /** Same, but only boxes whose overflow would show a bar if the content were wider (for the report). */
  docOverflowX: number
}

export async function startFrameProbe(page: Page) {
  await page.evaluate(() => {
    const w = window as unknown as { __probe?: { run: boolean; frames: Frame[] } }
    w.__probe = { run: true, frames: [] }
    const probe = w.__probe
    const ids = new WeakMap<Element, string>()
    let n = 0
    const idOf = (el: Element) => {
      const known = ids.get(el)
      if (known) return known
      const id = `${el.getAttribute("data-slot") ?? el.tagName.toLowerCase()}#${++n}`
      ids.set(el, id)
      return id
    }
    const t0 = performance.now()
    let wasOpen = new Map<string, boolean>()

    /** Opacity of everything that is animating out, and which elements were open last frame but vanished. */
    const readPopups = () => {
      const closing: Record<string, number> = {}
      const nowOpen = new Map<string, boolean>()
      for (const el of document.querySelectorAll("[data-open],[data-closed],[data-ending-style],[data-popup-open]")) {
        const exiting = el.hasAttribute("data-closed") || el.hasAttribute("data-ending-style")
        const id = idOf(el)
        if (exiting) closing[id] = +parseFloat(getComputedStyle(el).opacity).toFixed(3)
        nowOpen.set(id, !exiting)
      }
      const vanished = [...wasOpen].filter(([id, open]) => open && !nowOpen.has(id)).map(([id]) => id)
      wasOpen = nowOpen
      return { closing, vanished }
    }

    const barOf = (el: Element) => {
      const cs = getComputedStyle(el)
      const barPx = (el as HTMLElement).offsetHeight - el.clientHeight - parseFloat(cs.borderTopWidth) - parseFloat(cs.borderBottomWidth)
      return { cs, barPx }
    }

    /** Boxes in the open dialog that draw a horizontal bar because their content is wider than they are. */
    const readBars = () => {
      const hbars: Frame["hbars"] = []
      const dialog = document.querySelector("[role=dialog],[role=alertdialog]")
      for (const el of dialog ? [dialog, ...dialog.querySelectorAll("*")] : []) {
        if (el.scrollWidth <= el.clientWidth + 0.5) continue
        const { cs, barPx } = barOf(el)
        if (barPx > 0.5) hbars.push({ el: idOf(el), scrollWidth: el.scrollWidth, clientWidth: el.clientWidth, overflowX: cs.overflowX, barPx: Math.round(barPx) })
      }
      return hbars
    }

    const sample = () => {
      if (!probe.run) return
      const d = document.documentElement
      const header = document.querySelector("header")?.getBoundingClientRect()
      probe.frames.push({
        t: Math.round(performance.now() - t0),
        header: header ? { x: +header.x.toFixed(2), w: +header.width.toFixed(2) } : null,
        docClientWidth: d.clientWidth,
        scrollY: Math.round(window.scrollY),
        ...readPopups(),
        hbars: readBars(),
        docOverflowX: d.scrollWidth - d.clientWidth,
      })
      requestAnimationFrame(sample)
    }
    requestAnimationFrame(sample)
  })
}

export async function stopFrameProbe(page: Page): Promise<Frame[]> {
  return page.evaluate(() => {
    const w = window as unknown as { __probe: { run: boolean; frames: unknown[] } }
    w.__probe.run = false
    return w.__probe.frames
  }) as Promise<Frame[]>
}

/** Frames where an element that was already fading out got MORE opaque again: the visible flicker. */
export function opacityRebounds(frames: Frame[], tolerance = 0.03) {
  const last: Record<string, number> = {}
  const bad: { t: number; el: string; from: number; to: number }[] = []
  for (const f of frames) {
    for (const [el, op] of Object.entries(f.closing)) {
      if (el in last && op > last[el] + tolerance) bad.push({ t: f.t, el, from: last[el], to: op })
      last[el] = op
    }
  }
  return bad
}

/** Spread of the top bar's x and width over all frames (0 means the layout never moved). */
export function headerDrift(frames: Frame[]) {
  const boxes = frames.map((f) => f.header).filter((h): h is { x: number; w: number } => h !== null)
  const spread = (v: number[]) => (v.length ? Math.max(...v) - Math.min(...v) : 0)
  return { x: spread(boxes.map((b) => b.x)), w: spread(boxes.map((b) => b.w)) }
}
