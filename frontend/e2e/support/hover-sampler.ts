import type { Locator, Page } from "@playwright/test"
import { animationsIdle, nextFrames } from "./settle"

/**
 * Frame-by-frame witness of "the page shakes when I hover a chart": while the mouse moves over a widget it samples, on
 * every animation frame, whether any scrollbar appeared or vanished on the widget, its chart or any ancestor (scrolling
 * parents and the document), whether the chart or its card changed size, and every layout shift the browser reports.
 */
export interface HoverReport {
  frames: number
  /** Scrollbar appeared or vanished on a watched element (a toggle is one transition). */
  scrollbarToggles: number
  /** The chart or its card changed its content size. */
  sizeChanges: number
  /** Horizontal overflow of the document appeared or vanished. */
  documentOverflowToggles: number
  /** Sum of `layout-shift` entry values (without recent input). */
  layoutShift: number
  layoutShiftEntries: number
  events: string[]
}

const START = () => {
  type Watch = { name: string; el: Element }
  const w = window as unknown as { __hover?: { stop: () => HoverReport } }
  const widget = document.querySelector<HTMLElement>("[data-hover-target]")
  if (!widget) throw new Error("no [data-hover-target]")
  const chart = widget.querySelector<HTMLElement>("[data-chart]") ?? widget
  const watched: Watch[] = [{ name: "document", el: document.documentElement }, { name: "widget", el: widget }, { name: "chart", el: chart }]
  for (let el = widget.parentElement, i = 0; el && el !== document.documentElement; el = el.parentElement, i++) watched.push({ name: `ancestor${i}<${el.tagName.toLowerCase()}>`, el })

  const bars = (el: Element) => {
    const isDoc = el === document.documentElement
    const h = el as HTMLElement
    const vertical = isDoc ? window.innerWidth - h.clientWidth : h.offsetWidth - h.clientWidth - (h.offsetWidth - h.clientWidth > 0 ? Math.round(parseFloat(getComputedStyle(h).borderLeftWidth) + parseFloat(getComputedStyle(h).borderRightWidth)) : 0)
    const horizontal = isDoc ? window.innerHeight - h.clientHeight : h.offsetHeight - h.clientHeight - (h.offsetHeight - h.clientHeight > 0 ? Math.round(parseFloat(getComputedStyle(h).borderTopWidth) + parseFloat(getComputedStyle(h).borderBottomWidth)) : 0)
    return { v: Math.max(0, vertical) > 0, h: Math.max(0, horizontal) > 0 }
  }
  const prev = new Map<Element, { v: boolean; h: boolean }>(watched.map(({ el }) => [el, bars(el)]))
  const prevSize = new Map<Element, string>([widget, chart].map((el) => [el, `${(el as HTMLElement).clientWidth}x${(el as HTMLElement).clientHeight}`]))
  let prevOverflow = document.documentElement.scrollWidth > document.documentElement.clientWidth
  const report: HoverReport = { frames: 0, scrollbarToggles: 0, sizeChanges: 0, documentOverflowToggles: 0, layoutShift: 0, layoutShiftEntries: 0, events: [] }
  const note = (msg: string) => report.events.length < 12 && report.events.push(`frame ${report.frames}: ${msg}`)

  type Shift = { value: number; hadRecentInput: boolean; sources?: { node: Node | null; previousRect: DOMRect; currentRect: DOMRect }[] }
  const rect = (x: DOMRect) => `${Math.round(x.x)},${Math.round(x.y)} ${Math.round(x.width)}x${Math.round(x.height)}`
  const describe = (entry: Shift): string | null => {
    const src = entry.sources?.[0]
    const el = src?.node instanceof Element ? src.node : (src?.node?.parentElement ?? null)
    if (!src || !el) return null
    const cls = String(el.getAttribute("class") ?? "").split(" ").slice(0, 3).join(".")
    return `shift ${entry.value.toFixed(4)} ${el.tagName.toLowerCase()}.${cls}: ${rect(src.previousRect)} -> ${rect(src.currentRect)}`
  }
  const po = new PerformanceObserver((list) => {
    for (const entry of (list.getEntries() as unknown as Shift[]).filter((e) => !e.hadRecentInput)) {
      report.layoutShift += entry.value
      report.layoutShiftEntries++
      const text = describe(entry)
      if (text && report.events.length < 12) report.events.push(text)
    }
  })
  try {
    po.observe({ type: "layout-shift", buffered: false })
  } catch {
    /* not supported (WebKit): the scrollbar and size samples still run */
  }

  let running = true
  const tick = () => {
    if (!running) return
    report.frames++
    for (const { name, el } of watched) {
      const now = bars(el)
      const before = prev.get(el)
      if (before && (before.v !== now.v || before.h !== now.h)) {
        report.scrollbarToggles++
        note(`scrollbar on ${name}: v ${before.v}->${now.v}, h ${before.h}->${now.h}`)
      }
      prev.set(el, now)
    }
    for (const el of [widget, chart]) {
      const size = `${(el as HTMLElement).clientWidth}x${(el as HTMLElement).clientHeight}`
      if (prevSize.get(el) !== size) {
        report.sizeChanges++
        note(`${el === widget ? "widget" : "chart"} client size ${prevSize.get(el)} -> ${size}`)
        prevSize.set(el, size)
      }
    }
    const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth
    if (overflow !== prevOverflow) {
      report.documentOverflowToggles++
      note(`document horizontal overflow ${prevOverflow} -> ${overflow}`)
      prevOverflow = overflow
    }
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
  w.__hover = {
    stop: () => {
      running = false
      po.disconnect()
      return report
    },
  }
}

export async function startSampler(page: Page, widget: Locator): Promise<void> {
  await widget.evaluate((el) => {
    document.querySelectorAll("[data-hover-target]").forEach((n) => n.removeAttribute("data-hover-target"))
    el.setAttribute("data-hover-target", "")
  })
  await page.evaluate(START)
}

export async function stopSampler(page: Page): Promise<HoverReport> {
  return page.evaluate(() => (window as unknown as { __hover: { stop: () => HoverReport } }).__hover.stop())
}

/** Frames the sampler keeps watching after the pointer comes to rest: the tooltip's reaction (open, flip, clamp) plays out in the frames it records. */
const REST_FRAMES = 15

/** Moves the mouse across the widget: slowly along the middle, over every mark, then fast zig-zags like a nervous hand. */
export async function sweep(page: Page, widget: Locator): Promise<number> {
  await widget.evaluate((el) => el.scrollIntoView({ block: "center" }))
  await animationsIdle(page) // enter animations (bars grow, lines draw) are not the subject here
  const box = await widget.boundingBox()
  if (!box) return 0
  const marks = widget.locator("[data-mark]")
  const count = Math.min(await marks.count(), 24)
  let moves = 0
  const move = async (x: number, y: number, steps: number) => {
    await page.mouse.move(x, y, { steps })
    moves += steps
  }
  await move(box.x + 4, box.y + box.height / 2, 2)
  await move(box.x + box.width - 4, box.y + box.height / 2, 60)
  for (let i = 0; i < count; i++) {
    const b = await marks.nth(i).boundingBox()
    if (b) await move(b.x + b.width / 2, b.y + b.height / 2, 6)
  }
  for (let pass = 0; pass < 3; pass++) {
    await move(box.x + box.width * 0.9, box.y + box.height * 0.2, 3)
    await move(box.x + box.width * 0.1, box.y + box.height * 0.8, 3)
    await move(box.x + box.width * 0.95, box.y + box.height * 0.85, 3)
    await move(box.x + box.width * 0.05, box.y + box.height * 0.15, 3)
  }
  // Rest on the marks nearest the right and bottom edges, where tooltips used to spill out.
  if (count > 0) {
    for (const i of [count - 1, 0, count - 1]) {
      const b = await marks.nth(i).boundingBox()
      if (b) {
        await move(b.x + b.width - 2, b.y + b.height - 2, 4)
        await nextFrames(page, REST_FRAMES)
      }
    }
  }
  await move(box.x - 20, box.y - 20, 4)
  await nextFrames(page, REST_FRAMES)
  return moves
}
