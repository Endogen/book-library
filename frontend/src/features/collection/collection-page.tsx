"use client"

import { PanelLeftClose, Plus, SearchX } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import Link from "next/link"
import { useEffect, useMemo, useRef } from "react"
import { EmptyState } from "@/components/codex/EmptyState"
import { PageShell } from "@/components/codex/PageShell"
import { Button, buttonVariants } from "@/components/ui/button"
import { BookPreview, PreviewModal } from "@/features/book"
import { useAuth, useBooks } from "@/lib/api/hooks"
import type { BookPage, BookSummary } from "@/lib/api/schemas"
import { countActive, emptyFilters, forVisitor, serializeFilters, type BookFilters } from "@/lib/filters/codec"
import { useMotionPreset } from "@/lib/motion"
import { BulkBar } from "./bulk-bar"
import { CollectionToolbar } from "./collection-toolbar"
import { FilterPanel } from "./filter-panel"
import { ResultAnnouncer } from "./result-announcer"
import { useSelectAllMatching } from "./select-all"
import { useFilterSidebar } from "./use-filter-sidebar"
import { SelectionProvider, useSelection, useSelectionStore } from "./selection"
import { useCollectionFilters, usePreviewParam } from "./use-collection-url"
import { useView } from "./view-switcher"
import type { ViewMode } from "./view"
import { useViewShortcuts } from "./view-shortcuts"
import { VIEW_ATTR, useViewScroll } from "./use-view-scroll"
import { viewRegistry } from "./views/registry"

const sameFilters = (a: BookFilters, b: BookFilters) => serializeFilters(a).toString() === serializeFilters(b).toString()

/** Calls `onVisible` when the sentinel nears the viewport (infinite scroll). */
function useSentinel(onVisible: () => void, enabled: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el || !enabled) return
    const observer = new IntersectionObserver((entries) => entries.some((e) => e.isIntersecting) && onVisible(), { rootMargin: "800px 0px" })
    observer.observe(el)
    return () => observer.disconnect()
  }, [onVisible, enabled])
  return ref
}

function DesktopFilters({ filters, onChange, onHide }: { filters: BookFilters; onChange: (f: BookFilters) => void; onHide: () => void }) {
  const active = countActive(filters)
  return (
    <aside id="filter-sidebar" aria-label="Filters" className="sticky top-[4.75rem] hidden max-h-[calc(100dvh-6rem)] self-start overflow-y-auto border-r border-border pr-5 lg:block">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-display text-lg font-medium">Filters</h2>
        <div className="flex items-center gap-3">
          {active > 0 && (
            <button type="button" onClick={() => onChange({ ...emptyFilters(), sort: filters.sort })} className="text-xs font-medium text-brass-text underline-offset-4 hover:underline">
              Clear all
            </button>
          )}
          <button type="button" onClick={onHide} aria-label="Hide filters" title="Hide filters" className="grid size-8 place-items-center text-muted-foreground hover:text-foreground">
            <PanelLeftClose aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
      <FilterPanel filters={filters} onChange={onChange} />
    </aside>
  )
}

/** The books, with the filter sidebar beside them on wide screens unless the owner has hidden it. */
function WithSidebar({ open, filters, onChange, onHide, children }: { open: boolean; filters: BookFilters; onChange: (f: BookFilters) => void; onHide: () => void; children: React.ReactNode }) {
  return (
    <div className={open ? "lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-8" : undefined}>
      {open && <DesktopFilters filters={filters} onChange={onChange} onHide={onHide} />}
      {children}
    </div>
  )
}

function Results({ books, loading, filters, onClear }: { books: BookSummary[]; loading: boolean; filters: BookFilters; onClear: () => void }) {
  const { authenticated } = useAuth()
  if (!loading && books.length === 0) {
    const filtered = countActive(filters) > 0
    return filtered ? (
      <EmptyState
        illustration={<SearchX className="size-10 text-muted-foreground" strokeWidth={1.25} aria-hidden="true" />}
        title="No book matches these filters"
        description="Loosen a filter or clear them all to see the whole collection."
        action={<Button onClick={onClear}>Clear filters</Button>}
      />
    ) : (
      <EmptyState
        title="The shelves are bare"
        description={authenticated ? "Add your first book by scanning its barcode." : "Nothing has been catalogued yet."}
        action={
          authenticated ? (
            <Link href="/add" className={buttonVariants({ variant: "brass" })}>
              <Plus aria-hidden="true" /> Add a book
            </Link>
          ) : undefined
        }
      />
    )
  }
  return null
}

interface CollectionPageProps {
  initialFilters: BookFilters
  initialPage?: BookPage
  /** The account's default view as the server fetched it (what a fresh device opens with). */
  defaultView?: ViewMode
}

function CollectionBody({ initialFilters, initialPage, defaultView }: CollectionPageProps) {
  const { authenticated } = useAuth()
  const { filters: requested, setFilters } = useCollectionFilters()
  // A visitor's link may carry filters only the owner can use; the backend refuses those, so they are left out here.
  const filters = useMemo(() => (authenticated ? requested : forVisitor(requested)), [authenticated, requested])
  const { view, setView } = useView(defaultView)
  const sidebar = useFilterSidebar()
  useViewShortcuts(setView)
  useViewScroll(view)
  const preview = usePreviewParam()
  const selection = useSelection()
  const store = useSelectionStore()
  const fade = useMotionPreset("fade")

  const query = useBooks(filters, { initialPage: sameFilters(filters, initialFilters) ? initialPage : undefined })
  const { books } = query
  const selectAll = useSelectAllMatching(filters, query.total)
  const ids = useMemo(() => books.map((b) => b.id), [books])
  useEffect(() => store.setOrder(ids), [store, ids])

  const loadMore = () => query.hasNextPage && !query.isFetchingNextPage && query.fetchNextPage()
  const sentinel = useSentinel(loadMore, !!query.hasNextPage)
  const View = viewRegistry[view]
  const clear = () => setFilters({ ...emptyFilters(), sort: filters.sort })
  const loading = query.isPending

  return (
    <PageShell width="wide">
      <h1 className="sr-only">The collection</h1>
      <WithSidebar open={sidebar.open} filters={filters} onChange={setFilters} onHide={() => sidebar.setOpen(false)}>
        <section aria-label="Books" className="min-w-0">
          <ResultAnnouncer total={query.total} settled={!query.isFetching} signature={serializeFilters(filters).toString()} />
          <CollectionToolbar
            filters={filters}
            onChange={setFilters}
            total={query.total}
            loaded={books.length}
            isFetching={query.isFetching && !query.isPending}
            selection={selection}
            sidebar={{ open: sidebar.open, toggle: () => sidebar.setOpen(!sidebar.open) }}
          />
          {query.isError && !query.data ? (
            <EmptyState
              role="alert"
              title="The library could not be reached"
              description={query.error.message}
              action={<Button onClick={() => query.refetch()}>Try again</Button>}
            />
          ) : (
            <>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={view} {...{ [VIEW_ATTR]: view }} variants={fade} initial="hidden" animate="show" exit="exit">
                  <View books={books} onOpen={(book) => preview.open(book.id)} selection={selection} loading={loading} />
                </motion.div>
              </AnimatePresence>
              <Results books={books} loading={loading} filters={filters} onClear={clear} />
            </>
          )}
          <div ref={sentinel} aria-hidden="true" className="h-px" />
          {query.hasNextPage && (
            <div className="mt-8 flex justify-center">
              <Button variant="outline" onClick={loadMore} disabled={query.isFetchingNextPage}>
                {query.isFetchingNextPage ? "Loading…" : `Load more (${query.total - books.length} left)`}
              </Button>
            </div>
          )}
        </section>
      </WithSidebar>
      <BulkBar selection={selection} books={books} filters={filters} selectAll={selectAll} />
      {preview.id && (
        <PreviewModal onClose={preview.close} label="Book preview">
          <BookPreview bookId={preview.id} />
        </PreviewModal>
      )}
    </PageShell>
  )
}

/** Client half of `/`. Receives the SSR-fetched first page so first paint needs no round trip. */
export function CollectionPage(props: CollectionPageProps) {
  return (
    <SelectionProvider>
      <CollectionBody {...props} />
    </SelectionProvider>
  )
}
