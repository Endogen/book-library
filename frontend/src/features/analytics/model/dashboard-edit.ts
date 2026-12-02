/**
 * Pure edits of a dashboard's widget list: move, resize, reorder, duplicate, delete, patch. Layout maths lives in
 * `grid-layout`; everything here maps widgets <-> grid items and keeps the result gravity-compact.
 */
import type { Dashboard, Layout, Widget, WidgetType } from "@/lib/api/schemas/analytics"
import { addItem, compact, COLS, flow, moveItem, resizeItem, swapOrder, type GridItem } from "./grid-layout"
import { widgetId } from "./widget-factory"

/** Smallest cell count a widget stays legible at, per type. */
const MIN_SIZE: Partial<Record<WidgetType, [number, number]>> = {
  kpi: [2, 2],
  table: [4, 4],
  pivot: [4, 4],
  heatmap: [3, 4],
  text: [2, 2],
}

export function minSize(type: WidgetType): { minW: number; minH: number } {
  const [minW, minH] = MIN_SIZE[type] ?? [3, 3]
  return { minW, minH }
}

export const itemsOf = (widgets: Widget[]): GridItem[] => widgets.map((w) => ({ id: w.id, ...w.layout, ...minSize(w.type) }))

const asLayout = (i: GridItem): Layout => ({ x: i.x, y: i.y, w: i.w, h: i.h })

/** The widgets with the positions of `items` (matched by id), original order kept. */
export function withItems(widgets: Widget[], items: GridItem[]): Widget[] {
  const byId = new Map(items.map((i) => [i.id, i]))
  return widgets.map((w) => {
    const item = byId.get(w.id)
    return item ? { ...w, layout: asLayout(item) } : w
  })
}

export const moveWidget = (widgets: Widget[], id: string, x: number, y: number): Widget[] => withItems(widgets, moveItem(itemsOf(widgets), id, x, y))
export const resizeWidget = (widgets: Widget[], id: string, w: number, h: number): Widget[] => withItems(widgets, resizeItem(itemsOf(widgets), id, w, h))

/** Moves a widget by whole cells (keyboard). */
export function nudgeWidget(widgets: Widget[], id: string, dx: number, dy: number): Widget[] {
  const w = widgets.find((x) => x.id === id)
  return w ? moveWidget(widgets, id, w.layout.x + dx, w.layout.y + dy) : widgets
}

/** Grows or shrinks a widget by whole cells (keyboard), within its minimum size and the grid. */
export function growWidget(widgets: Widget[], id: string, dw: number, dh: number): Widget[] {
  const w = widgets.find((x) => x.id === id)
  return w ? resizeWidget(widgets, id, w.layout.w + dw, w.layout.h + dh) : widgets
}

/** Preset widths for the width stepper (touch editing): a quarter, a third, a half, two thirds, full. */
export const WIDTH_STEPS = [3, 4, 6, 8, 12] as const

export function stepWidth(width: number, direction: -1 | 1): number {
  const steps = [...WIDTH_STEPS]
  if (direction > 0) return steps.find((s) => s > width) ?? COLS
  return [...steps].reverse().find((s) => s < width) ?? steps[0]
}

/** Moves a widget one place earlier (-1) or later (1) in reading order and flows the grid again (touch editing). */
export function reorderWidget(widgets: Widget[], id: string, direction: -1 | 1): Widget[] {
  const items = itemsOf(widgets)
  const order = swapOrder(items, id, direction)
  return withItems(widgets, compact(flow(order)))
}

export function removeWidget(widgets: Widget[], id: string): Widget[] {
  const rest = widgets.filter((w) => w.id !== id)
  return withItems(rest, compact(itemsOf(rest)))
}

/** A copy of the widget with a new id, "(copy)" appended to the title, placed in the first free slot. */
export function duplicateWidget(widgets: Widget[], id: string): Widget[] {
  const source = widgets.find((w) => w.id === id)
  if (!source) return widgets
  const copy: Widget = { ...structuredClone(source), id: widgetId(widgets.map((w) => w.id)), title: source.title ? `${source.title} (copy)` : source.title }
  const placed = addItem(itemsOf(widgets), { id: copy.id, ...copy.layout, ...minSize(copy.type) })
  return withItems([...widgets, copy], placed)
}

/** Adds a widget, settling it in the first free slot. */
export function appendWidget(widgets: Widget[], widget: Widget): Widget[] {
  const placed = addItem(itemsOf(widgets), { id: widget.id, ...widget.layout, ...minSize(widget.type) })
  return withItems([...widgets, widget], placed)
}

export function patchWidget(widgets: Widget[], id: string, patch: Partial<Omit<Widget, "id" | "layout">>): Widget[] {
  return widgets.map((w) => (w.id === id ? { ...w, ...patch } : w))
}

/** Same fields a PUT would carry, so edits that change nothing do not trigger a save. */
export const sameContent = (a: Dashboard, b: Dashboard): boolean =>
  a.name === b.name && a.icon === b.icon && JSON.stringify(a.global_filter) === JSON.stringify(b.global_filter) && JSON.stringify(a.date_range ?? null) === JSON.stringify(b.date_range ?? null) && JSON.stringify(a.widgets) === JSON.stringify(b.widgets)

export function duplicateName(name: string, existing: readonly string[]): string {
  const base = `${name} (copy)`
  if (!existing.includes(base)) return base
  let n = 2
  while (existing.includes(`${name} (copy ${n})`)) n++
  return `${name} (copy ${n})`
}

/** The list with the item at `index` moved one place up (-1) or down (1); unchanged at the ends. */
export function shiftIn<T>(list: readonly T[], index: number, direction: -1 | 1): T[] {
  const j = index + direction
  const next = [...list]
  if (index < 0 || index >= list.length || j < 0 || j >= list.length) return next
  ;[next[index], next[j]] = [next[j], next[index]]
  return next
}

/** `base`, or `base 2`, `base 3`... when taken. */
export function uniqueName(base: string, existing: readonly string[]): string {
  if (!existing.includes(base)) return base
  let n = 2
  while (existing.includes(`${base} ${n}`)) n++
  return `${base} ${n}`
}
