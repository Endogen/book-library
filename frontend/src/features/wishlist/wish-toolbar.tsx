"use client"

import { Search } from "lucide-react"
import { useId } from "react"
import { Input } from "@/components/ui/input"
import { Select } from "@/components/ui/select"
import { WISH_PRIORITIES, type WishPriority } from "@/lib/api/schemas"
import { cn } from "@/lib/utils"
import { PRIORITY_LABELS, SORTS, SORT_LABELS, type WishSort } from "./model"

interface WishToolbarProps {
  priority: WishPriority | null
  counts: Record<WishPriority, number> & { all: number }
  onPriority: (p: WishPriority | null) => void
  sort: WishSort
  onSort: (s: WishSort) => void
  q: string
  onQ: (q: string) => void
}

/** Priority as the view switcher marks a choice: a brighter label and a brass underline, nothing else. */
function PriorityFilter({ priority, counts, onPriority }: Pick<WishToolbarProps, "priority" | "counts" | "onPriority">) {
  const options: { value: WishPriority | null; label: string; count: number }[] = [
    { value: null, label: "All", count: counts.all },
    ...WISH_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p], count: counts[p] })),
  ]
  return (
    <div role="group" aria-label="Show priority" className="flex min-w-0 border border-input bg-muted p-0.5 sm:inline-flex">
      {options.map((o) => {
        const active = o.value === priority
        return (
          <button
            key={o.label}
            type="button"
            aria-pressed={active}
            onClick={() => onPriority(o.value)}
            className={cn(
              "relative inline-flex h-8 flex-1 items-center justify-center gap-1.5 px-2.5 text-xs font-medium text-muted-foreground transition-colors outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring sm:flex-none touch:h-11",
              active && "text-foreground after:absolute after:inset-x-1.5 after:bottom-0 after:h-0.5 after:bg-brass",
            )}
          >
            {o.label}
            <span className="numeric text-[0.6875rem] opacity-70">{o.count}</span>
          </button>
        )
      })}
    </div>
  )
}

export function WishToolbar({ priority, counts, onPriority, sort, onSort, q, onQ }: WishToolbarProps) {
  const searchId = useId()
  return (
    <div className="mb-2 grid gap-2 sm:flex sm:flex-wrap sm:items-center">
      <PriorityFilter priority={priority} counts={counts} onPriority={onPriority} />
      <div className="flex min-w-0 flex-1 gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-xs">
          <label htmlFor={searchId} className="sr-only">
            Filter the wishlist
          </label>
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input id={searchId} type="search" placeholder="Filter by title, author, note" value={q} onChange={(e) => onQ(e.target.value)} className="pl-8" />
        </div>
        <Select aria-label="Sort the wishlist" size="sm" value={sort} options={SORTS.map((s) => ({ value: s, label: SORT_LABELS[s] }))} onValueChange={(v) => onSort(v as WishSort)} className="ml-auto w-36 shrink-0 sm:w-48" />
      </div>
    </div>
  )
}
