import Link from "next/link"
import { EmptyState } from "@/components/codex/EmptyState"
import { PageShell } from "@/components/codex/PageShell"
import { buttonVariants } from "@/components/ui/button"

export const metadata = { title: "Page not found" }

export default function NotFound() {
  return (
    <PageShell width="prose" className="py-16">
      <p className="eyebrow mb-3 text-center">Error 404</p>
      <EmptyState
        level={1}
        title="This page is not on our shelves"
        description="The book or page you asked for has been moved, lent out, or never existed."
        action={
          <Link href="/" className={buttonVariants({ variant: "default" })}>
            Back to the collection
          </Link>
        }
      />
    </PageShell>
  )
}
