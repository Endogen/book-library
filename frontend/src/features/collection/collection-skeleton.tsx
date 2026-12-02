import { PageHeader, PageShell } from "@/components/codex/PageShell"
import { Skeleton } from "@/components/ui/skeleton"
import { LibrarySkeleton } from "./views/library-view"

/** Static shell for `/` while the dynamic part streams. Mirrors the real layout to avoid shift. */
export function CollectionSkeleton() {
  return (
    <PageShell width="wide">
      <PageHeader eyebrow="Codex" title="The collection" description="Opening the shelves…" />
      <div className="lg:grid lg:grid-cols-[16.5rem_minmax(0,1fr)] lg:gap-8">
        <div className="hidden space-y-3 lg:block" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} className="h-9 w-full" />
          ))}
        </div>
        <div>
          <Skeleton className="mb-6 h-9 w-full" aria-hidden="true" />
          <LibrarySkeleton />
        </div>
      </div>
    </PageShell>
  )
}
