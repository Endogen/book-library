"use client"

import { useVirtualizer, type Virtualizer } from "@tanstack/react-virtual"
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react"
import { useCallback, useEffect, useRef, useState } from "react"
import { cn } from "@/lib/utils"
import { GRID_GAP, railMetrics, type Density } from "./grid-layout"
import { PosterCard, type PosterHandlers } from "./PosterCard"
import type { Rail } from "./rails"

export const RAIL_HEADER = 52
/** Gap under an expanded rail. */
export const RAIL_GAP = 20

/** Height of a rail section: the header, plus the card row when expanded. */
export function railSectionHeight(density: Density, collapsed: boolean): number {
  return collapsed ? RAIL_HEADER : RAIL_HEADER + railMetrics(density).height + RAIL_GAP
}

/** Mouse drag-to-scroll (touch and trackpads scroll natively). Swallows the click that ends a drag. */
function useDragScroll(ref: React.RefObject<HTMLDivElement | null>) {
  const drag = useRef({ down: false, moved: false, x: 0, left: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const down = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return
      drag.current = { down: true, moved: false, x: e.clientX, left: el.scrollLeft }
    }
    const move = (e: PointerEvent) => {
      const d = drag.current
      if (!d.down) return
      const dx = e.clientX - d.x
      if (!d.moved && Math.abs(dx) > 5) {
        d.moved = true
        el.dataset.dragging = "true"
      }
      if (d.moved) el.scrollLeft = d.left - dx
    }
    const up = () => {
      drag.current.down = false
      delete el.dataset.dragging
    }
    const click = (e: MouseEvent) => {
      if (!drag.current.moved) return
      e.preventDefault()
      e.stopPropagation()
      drag.current.moved = false
    }
    el.addEventListener("pointerdown", down)
    window.addEventListener("pointermove", move)
    window.addEventListener("pointerup", up)
    el.addEventListener("click", click, true)
    return () => {
      el.removeEventListener("pointerdown", down)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerup", up)
      el.removeEventListener("click", click, true)
    }
  }, [ref])
}

function useScrollEdges(ref: React.RefObject<HTMLDivElement | null>, deps: unknown[]) {
  const [edges, setEdges] = useState({ start: true, end: false })
  const update = useCallback(() => {
    const el = ref.current
    if (!el) return
    const next = { start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 }
    setEdges((cur) => (cur.start === next.start && cur.end === next.end ? cur : next))
  }, [ref])
  useEffect(() => {
    const el = ref.current
    if (!el) return
    update()
    el.addEventListener("scroll", update, { passive: true })
    return () => el.removeEventListener("scroll", update)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are the caller's re-measure triggers
  }, [update, ref, ...deps])
  return edges
}

export interface RailSectionProps extends PosterHandlers {
  rail: Rail
  railIndex: number
  density: Density
  collapsed: boolean
  onToggle: (key: string) => void
  activeId: string | null
  selectedIds: ReadonlySet<string>
  selecting: boolean
  tabbableId: string | null
  /** Lets the keyboard handler scroll a not-yet-mounted card into view. */
  register: (key: string, virtualizer: Virtualizer<HTMLDivElement, Element> | null) => void
}

function Arrow({ dir, disabled, onClick }: { dir: "prev" | "next"; disabled: boolean; onClick: () => void }) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={dir === "prev" ? "Scroll left" : "Scroll right"}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "absolute top-[38%] z-20 hidden size-11 -translate-y-1/2 items-center justify-center border border-rule-strong bg-popover/95 text-foreground shadow-lifted transition-opacity outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-0 md:flex [@media(hover:none)]:hidden",
        dir === "prev" ? "left-1" : "right-1",
        "opacity-0 group-hover/rail:opacity-100 group-focus-within/rail:opacity-100",
      )}
    >
      <Icon className="size-5" aria-hidden="true" />
    </button>
  )
}

/** One horizontal rail: collapsible header, snap-scrolling virtualised cards, arrows and drag. */
export function RailSection({ rail, railIndex, density, collapsed, onToggle, activeId, selectedIds, selecting, tabbableId, register, ...handlers }: RailSectionProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const { cardWidth, height } = railMetrics(density)
  // eslint-disable-next-line react-hooks/incompatible-library -- the virtualiser is only used where it is created
  const virtualizer = useVirtualizer({
    horizontal: true,
    count: collapsed ? 0 : rail.books.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => cardWidth + GRID_GAP,
    getItemKey: (i) => rail.books[i].id,
    overscan: 4,
    paddingStart: 2,
    paddingEnd: 2,
  })
  useEffect(() => {
    register(rail.key, virtualizer)
    return () => register(rail.key, null)
  }, [rail.key, register, virtualizer])
  useDragScroll(scroller)
  const edges = useScrollEdges(scroller, [collapsed, rail.books.length, cardWidth])
  const scrollBy = (dir: 1 | -1) => scroller.current?.scrollBy({ left: dir * scroller.current.clientWidth * 0.85, behavior: "smooth" })
  const bodyId = `rail-${rail.key}`
  const count = rail.total > rail.books.length ? `${rail.books.length} of ${rail.total}` : String(rail.total)

  return (
    <section aria-label={rail.label} className="group/rail relative">
      <h3 className="flex h-[52px] items-center">
        <button
          type="button"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          onClick={() => onToggle(rail.key)}
          className="group/head -ml-1 flex min-h-11 items-baseline gap-3 px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronDown aria-hidden="true" className={cn("size-4 self-center text-muted-foreground transition-transform duration-200", collapsed && "-rotate-90")} />
          <span className="font-display text-xl font-medium">{rail.label}</span>
          <span className="numeric text-xs text-muted-foreground">{count}</span>
        </button>
        <span aria-hidden="true" className="ml-4 hidden h-px flex-1 bg-rule sm:block" />
      </h3>
      {!collapsed && (
        <div className="relative" id={bodyId}>
          <div ref={scroller} className="cx-rail-scroller -mx-1 overflow-x-auto overflow-y-hidden px-1 pt-3" style={{ height: height + 12 }}>
            <div role="list" aria-label={rail.label} style={{ width: virtualizer.getTotalSize(), height, position: "relative" }}>
              {virtualizer.getVirtualItems().map((v) => {
                const book = rail.books[v.index]
                return (
                  <PosterCard
                    key={book.id}
                    book={book}
                    width={cardWidth}
                    active={book.id === activeId}
                    selected={selectedIds.has(book.id)}
                    selecting={selecting}
                    tabbable={tabbableId ? book.id === tabbableId : railIndex === 0 && v.index === 0}
                    row={railIndex}
                    col={v.index}
                    style={{ position: "absolute", top: 0, left: 0, transform: `translateX(${v.start}px)`, scrollSnapAlign: "start" }}
                    {...handlers}
                  />
                )
              })}
            </div>
          </div>
          <Arrow dir="prev" disabled={edges.start} onClick={() => scrollBy(-1)} />
          <Arrow dir="next" disabled={edges.end} onClick={() => scrollBy(1)} />
        </div>
      )}
    </section>
  )
}
