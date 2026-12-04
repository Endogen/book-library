import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { BookSummary } from "@/lib/api/schemas"
import { bookSummarySchema } from "@/lib/api/schemas/book"
import type { SelectionApi } from "../selection"
import { ShelfView } from "./shelf-view"
import * as pack from "./shelf/pack"

const books: BookSummary[] = Array.from({ length: 40 }, (_, i) => bookSummarySchema.parse({ id: `b${i}`, title: `Book ${i}`, authors: ["A"] }))
const selection: SelectionApi = { active: false, selected: new Set(), count: 0, isSelected: () => false, toggle: vi.fn(), selectAll: vi.fn(), clear: vi.fn(), setActive: vi.fn() }

/** A page whose shelf sits `top` px below the viewport's top and is `width` px wide; `moveShelf` plays the layout shift and fires the observers. */
function stubLayout(initial: { top: number; width: number }) {
  const layout = { ...initial }
  const callbacks = new Set<() => void>()
  class FakeObserver {
    constructor(private readonly cb: () => void) {}
    observe() {
      callbacks.add(this.cb)
    }
    unobserve() {}
    disconnect() {
      callbacks.delete(this.cb)
    }
  }
  vi.stubGlobal("ResizeObserver", FakeObserver)
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(() => layout.width)
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(() => ({ top: layout.top, left: 0, width: layout.width, height: 500, right: layout.width, bottom: layout.top + 500, x: 0, y: layout.top, toJSON: () => ({}) }))
  return {
    moveShelf: (next: Partial<typeof layout>) =>
      act(() => {
        Object.assign(layout, next)
        callbacks.forEach((cb) => cb())
      }),
  }
}

const renderShelf = () => render(<ShelfView books={books} onOpen={vi.fn()} selection={selection} />)

describe("ShelfView layout", () => {
  let packed: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    packed = vi.spyOn(pack, "packShelves")
  })
  afterEach(() => vi.restoreAllMocks())

  it("draws the shelves once the container has been measured", () => {
    stubLayout({ top: 334, width: 380 })
    renderShelf()
    expect(screen.getAllByRole("button").length).toBeGreaterThan(3)
    expect(packed).toHaveBeenCalled()
  })

  it("keeps the shelves as they are when the toolbar above loses a line and the container only moves down the page", () => {
    const page = stubLayout({ top: 334, width: 380 })
    renderShelf()
    packed.mockClear()
    page.moveShelf({ top: 286 })
    expect(packed, "packing depends on the width alone").not.toHaveBeenCalled()
  })

  it("packs again when the container's width changes", () => {
    const page = stubLayout({ top: 334, width: 380 })
    renderShelf()
    packed.mockClear()
    page.moveShelf({ width: 760 })
    expect(packed).toHaveBeenCalledTimes(1)
  })
})
