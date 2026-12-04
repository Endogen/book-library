"use client"

import { ArrowDownUp, CheckSquare, PanelLeftClose, PanelLeftOpen, SlidersHorizontal, X } from "lucide-react"
import { useState } from "react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import { useAuth } from "@/lib/api/hooks"
import { DEFAULT_SORT, activeChips, countActive, emptyFilters, removeChip, sortOptionsFor, type BookFilters, type Sort } from "@/lib/filters/codec"
import { cn } from "@/lib/utils"
import { FilterPanel } from "./filter-panel"
import type { SelectionApi } from "./selection"

function SortMenu({ value, onChange }: { value: Sort; onChange: (sort: Sort) => void }) {
  const { authenticated } = useAuth()
  const options = sortOptionsFor(authenticated)
  const current = options.find((o) => o.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label={`Sort: ${current?.label ?? value}`} />}>
        <ArrowDownUp aria-hidden="true" />
        <span className="hidden sm:inline">{current?.label ?? "Sort"}</span>
        <span className="sm:hidden">Sort</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-48">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as Sort)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value}>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Mobile/tablet filter drawer: same panel as the desktop sidebar, inside a sheet. */
function FilterDrawer({ filters, onChange, total }: { filters: BookFilters; onChange: (f: BookFilters) => void; total: number }) {
  const [open, setOpen] = useState(false)
  const active = countActive(filters)
  // "Clear all" here leaves the search text alone (it is not one of the panel's filters), so it has nothing to do for a search alone.
  const clearable = active - (filters.q ? 1 : 0)
  return (
    <>
      <Button variant="outline" size="sm" className="lg:hidden" onClick={() => setOpen(true)}>
        <SlidersHorizontal aria-hidden="true" />
        Filters
        {active > 0 && <span className="numeric ml-0.5 bg-primary px-1.5 text-[0.6875rem] font-semibold text-primary-foreground">{active}</span>}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="left" className="w-[88vw] max-w-sm gap-0 p-0">
          <SheetHeader className="border-b border-border p-5">
            <p className="eyebrow">Refine</p>
            <SheetTitle className="font-display text-xl">Filters</SheetTitle>
            <SheetDescription>{total} {total === 1 ? "book matches" : "books match"}.</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto px-5 py-4">
            <FilterPanel filters={filters} onChange={onChange} />
          </div>
          <SheetFooter className="safe-pb flex-row gap-2 border-t border-border bg-muted/50 p-4">
            <Button variant="outline" className="flex-1" disabled={clearable === 0} onClick={() => onChange({ ...emptyFilters(), q: filters.q, sort: filters.sort })}>
              Clear all
            </Button>
            <Button className="flex-1" onClick={() => setOpen(false)}>
              Show {total}
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>
    </>
  )
}

/** Wide screens: shows or hides the filter sidebar. Hidden filters still count, so you can tell some are on. */
function SidebarToggle({ open, onToggle, active }: { open: boolean; onToggle: () => void; active: number }) {
  const Icon = open ? PanelLeftClose : PanelLeftOpen
  return (
    <Button variant="outline" size="sm" className="hidden lg:inline-flex" aria-expanded={open} aria-controls="filter-sidebar" onClick={onToggle}>
      <Icon aria-hidden="true" />
      {open ? "Hide filters" : "Show filters"}
      {!open && active > 0 && <span className="numeric ml-0.5 bg-primary px-1.5 text-[0.6875rem] font-semibold text-primary-foreground">{active}</span>}
    </Button>
  )
}

function FilterChips({ filters, onChange }: { filters: BookFilters; onChange: (f: BookFilters) => void }) {
  const chips = activeChips(filters)
  if (chips.length === 0) return null
  return (
    <ul aria-label="Active filters" className="flex flex-wrap items-center gap-1.5">
      {chips.map((chip) => (
        <li key={`${chip.key}:${chip.value ?? ""}`}>
          <button
            type="button"
            onClick={() => onChange(removeChip(filters, chip))}
            aria-label={`Remove filter ${chip.label}`}
            className="group inline-flex h-7 items-center gap-1.5 border border-brass/50 bg-brass/10 pr-1.5 pl-2.5 text-xs font-medium transition-colors outline-none hover:bg-brass/20 focus-visible:ring-2 focus-visible:ring-ring touch:h-9"
          >
            {chip.label}
            <X aria-hidden="true" className="size-3.5 text-muted-foreground group-hover:text-foreground" />
          </button>
        </li>
      ))}
      <li>
        <button
          type="button"
          onClick={() => onChange({ ...emptyFilters(), sort: filters.sort })}
          className="px-2 text-xs font-medium text-brass-text underline-offset-4 hover:underline touch:min-h-9"
        >
          Clear all
        </button>
      </li>
    </ul>
  )
}

interface ToolbarProps {
  filters: BookFilters
  onChange: (f: BookFilters) => void
  total: number
  loaded: number
  isFetching: boolean
  selection: SelectionApi
  /** The wide-screen sidebar's state and its toggle. */
  sidebar: { open: boolean; toggle: () => void }
}

/** Result count, sort, filter drawer trigger, selection toggle, and active-filter chips. */
export function CollectionToolbar({ filters, onChange, total, loaded, isFetching, selection, sidebar }: ToolbarProps) {
  return (
    <div className="mb-6 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* No aria-live here: ResultAnnouncer is the one place that announces the count. */}
        <p className="mr-auto text-sm text-muted-foreground">
          <span className="numeric font-display text-xl font-medium text-foreground">{total}</span>{" "}
          {total === 1 ? "book" : "books"}
          {loaded < total && <span className="numeric"> · showing {loaded}</span>}
          {isFetching && <span className="ml-2 inline-block size-1.5 animate-pulse bg-brass align-middle" aria-label="Updating" />}
        </p>
        <Button
          variant={selection.active ? "default" : "outline"}
          size="sm"
          aria-pressed={selection.active}
          onClick={() => selection.setActive(!selection.active)}
          className={cn(!selection.active && "text-foreground")}
        >
          <CheckSquare aria-hidden="true" />
          Select
        </Button>
        <SortMenu value={filters.sort ?? DEFAULT_SORT} onChange={(sort) => onChange({ ...filters, sort })} />
        <SidebarToggle open={sidebar.open} onToggle={sidebar.toggle} active={countActive(filters)} />
        <FilterDrawer filters={filters} onChange={onChange} total={total} />
      </div>
      <FilterChips filters={filters} onChange={onChange} />
    </div>
  )
}
