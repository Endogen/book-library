import { Hammer } from "lucide-react"
import Link from "next/link"
import { EmptyState } from "@/components/codex/EmptyState"
import { PageHeader, PageShell } from "@/components/codex/PageShell"
import { buttonVariants } from "@/components/ui/button"

/**
 * Route that exists so navigation never 404s, but whose feature is built in a later wave.
 * Replace the page body with the real feature; keep the route file.
 */
export function PlannedPage({ title, eyebrow, note }: { title: string; eyebrow: string; note: string }) {
  return (
    <PageShell width="prose">
      <PageHeader eyebrow={eyebrow} title={title} />
      <EmptyState
        illustration={<Hammer className="size-10 text-brass-text" strokeWidth={1.25} aria-hidden="true" />}
        title="This room is being fitted out"
        description={note}
        action={
          <Link href="/" className={buttonVariants({ variant: "outline" })}>
            Back to the collection
          </Link>
        }
      />
    </PageShell>
  )
}
