"use client"

import { GalleryHorizontalEnd, LayoutGrid } from "lucide-react"
import { useMemo } from "react"
import { Skeleton } from "@/components/ui/skeleton"
import { useLocalSetting } from "@/hooks/use-local-setting"
import { ChoiceControl, OptionsBar, type Choice } from "./choice-control"
import { LibraryGrid } from "./library/LibraryGrid"
import { LibraryRails } from "./library/LibraryRails"
import { DENSITIES, DENSITY_LABELS, type Density } from "./library/grid-layout"
import { RAIL_LABELS, RAIL_MODES, buildRails, type RailMode } from "./library/rails"
import { useTouchPeek } from "./library/use-touch-peek"
import { useElementBox } from "./use-element-box"
import type { CollectionViewProps } from "./types"

const LAYOUTS = ["grid", "rails"] as const
type Layout = (typeof LAYOUTS)[number]

const LAYOUT_OPTIONS: Choice<Layout>[] = [
  { value: "grid", label: (<><LayoutGrid className="size-3.5" aria-hidden="true" />Grid</>), title: "Grid" },
  { value: "rails", label: (<><GalleryHorizontalEnd className="size-3.5" aria-hidden="true" />Rails</>), title: "Rails" },
]
const DENSITY_OPTIONS: Choice<Density>[] = DENSITIES.map((d) => ({ value: d, label: d.toUpperCase(), title: `${DENSITY_LABELS[d]} covers` }))
const RAIL_OPTIONS: Choice<RailMode>[] = RAIL_MODES.map((m) => ({ value: m, label: RAIL_LABELS[m] }))

/**
 * The poster wall: a responsive cover grid (S/M/L) or horizontal rails, both virtualised.
 * Hover (or a first tap on touch) lifts a poster, tilts it toward the pointer with glare
 * and foil sheen, and slides up its info strip.
 */
export function LibraryView({ books, onOpen, selection, loading }: CollectionViewProps) {
  const { ref, box } = useElementBox()
  const [layout, setLayout] = useLocalSetting<Layout>("codex.library.layout", "grid", LAYOUTS)
  const [density, setDensity] = useLocalSetting<Density>("codex.library.density", "m", DENSITIES)
  const [railMode, setRailMode] = useLocalSetting<RailMode>("codex.library.rails", "smart", RAIL_MODES)
  const { activeId, onActivate, trackPointer } = useTouchPeek(onOpen, selection)
  const rails = useMemo(() => (layout === "rails" ? buildRails(books, railMode) : []), [books, layout, railMode])

  if (loading && books.length === 0) return <LibrarySkeleton />
  const common = { activeId, selectedIds: selection.selected, selecting: selection.active, onActivate }
  return (
    <div>
      <OptionsBar>
        <ChoiceControl value={layout} onChange={setLayout} options={LAYOUT_OPTIONS} label="Layout" compact />
        <ChoiceControl value={density} onChange={setDensity} options={DENSITY_OPTIONS} label="Size" compact />
        {layout === "rails" && <ChoiceControl value={railMode} onChange={setRailMode} options={RAIL_OPTIONS} label="Rails" />}
      </OptionsBar>
      <div ref={ref} onPointerDownCapture={trackPointer}>
        {!box ? (
          <LibrarySkeleton />
        ) : layout === "grid" ? (
          <LibraryGrid books={books} width={box.width} top={box.top} density={density} {...common} />
        ) : (
          <LibraryRails rails={rails} top={box.top} density={density} {...common} />
        )}
      </div>
    </div>
  )
}

/** Grid of ghost posters. Also the static shell for `/` while the dynamic part streams. */
export function LibrarySkeleton() {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-[repeat(auto-fill,minmax(9.5rem,1fr))]" aria-hidden="true">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-[2/3] w-full" />
          <Skeleton className="mt-2.5 h-3.5 w-4/5" />
          <Skeleton className="mt-1.5 h-3 w-1/2" />
        </div>
      ))}
    </div>
  )
}
