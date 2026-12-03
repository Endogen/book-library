"use client"

import { useWindowVirtualizer } from "@tanstack/react-virtual"
import type { Virtualizer } from "@tanstack/react-virtual"
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { NAV_KEYS, liveTabStop, moveFocus } from "../roving"
import type { Density } from "./grid-layout"
import { focusPosterWhenMounted } from "./focus"
import type { PosterHandlers } from "./PosterCard"
import { RailSection, railSectionHeight } from "./RailSection"
import type { Rail } from "./rails"

interface LibraryRailsProps extends PosterHandlers {
  rails: Rail[]
  top: number
  density: Density
  activeId: string | null
  selectedIds: ReadonlySet<string>
  selecting: boolean
}

type RailVirtualizer = Virtualizer<HTMLDivElement, Element>

/** Rails stacked vertically (virtualised); each rail scrolls sideways and can be folded away. */
export function LibraryRails({ rails, top, density, activeId, selectedIds, selecting, ...handlers }: LibraryRailsProps) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set())
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const shown = useMemo(() => rails.flatMap((r) => r.books), [rails])
  const tabbableId = liveTabStop(focusedId, shown)
  const inner = useRef(new Map<string, RailVirtualizer>())

  const toggle = useCallback(
    (key: string) =>
      setCollapsed((cur) => {
        const next = new Set(cur)
        if (!next.delete(key)) next.add(key)
        return next
      }),
    [],
  )
  const register = useCallback((key: string, v: RailVirtualizer | null) => {
    if (v) inner.current.set(key, v)
    else inner.current.delete(key)
  }, [])

  // A folded rail has nothing to focus: it is an empty row for keyboard movement.
  const centers = useMemo(() => rails.map((r) => (collapsed.has(r.key) ? [] : r.books.map((_, i) => i))), [rails, collapsed])

  const virtualizer = useWindowVirtualizer({
    count: rails.length,
    estimateSize: (i) => railSectionHeight(density, collapsed.has(rails[i].key)),
    getItemKey: (i) => rails[i].key,
    overscan: 2,
    scrollMargin: top,
  })
  useEffect(() => virtualizer.measure(), [density, collapsed, rails, virtualizer])

  const onKeyDown = useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      const target = (e.target as Element).closest<HTMLElement>("[data-poster]")
      if (!target || !NAV_KEYS.has(e.key)) return
      const at = { row: Number(target.dataset.row), col: Number(target.dataset.col) }
      const next = moveFocus(e.key, at, centers, e.ctrlKey || e.metaKey)
      e.preventDefault()
      if (!next) return
      const book = rails[next.row].books[next.col]
      setFocusedId(book.id)
      virtualizer.scrollToIndex(next.row, { align: "auto" })
      inner.current.get(rails[next.row].key)?.scrollToIndex(next.col, { align: "auto" })
      focusPosterWhenMounted(book.id)
    },
    [centers, rails, virtualizer],
  )

  return (
    <div onKeyDown={onKeyDown} style={{ height: virtualizer.getTotalSize(), position: "relative" }}>
      {virtualizer.getVirtualItems().map((v) => {
        const rail = rails[v.index]
        return (
          <div key={v.key} className="absolute top-0 left-0 w-full" style={{ transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)` }}>
            <RailSection
              rail={rail}
              railIndex={v.index}
              density={density}
              collapsed={collapsed.has(rail.key)}
              onToggle={toggle}
              activeId={activeId}
              selectedIds={selectedIds}
              selecting={selecting}
              tabbableId={tabbableId}
              register={register}
              {...handlers}
            />
          </div>
        )
      })}
    </div>
  )
}
