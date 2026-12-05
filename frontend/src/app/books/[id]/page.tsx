import { Suspense } from "@/components/suspense"
import { DEMO } from "@/demo/config"
import { bookParams } from "@/demo/dataset"
import { RequestTimeMetadata, bookMetadata } from "@/features/book/server"
import { BookDetail } from "@/features/book"
import { PageShell } from "@/components/codex/PageShell"
import { Skeleton } from "@/components/ui/skeleton"

/** The static export (GitHub Pages demo) must name every id it renders; a server build renders them on demand. */
export const generateStaticParams = DEMO ? bookParams : undefined

export const generateMetadata = ({ params }: PageProps<"/books/[id]">) => bookMetadata("detail", params)

async function Detail({ params }: { params: PageProps<"/books/[id]">["params"] }) {
  const { id } = await params
  return <BookDetail id={id} />
}

/** Full-page book detail (direct visit, refresh, or the preview's "Open"). */
export default function Page({ params }: PageProps<"/books/[id]">) {
  return (
    <>
      <Suspense
        fallback={
          <PageShell width="prose">
            <Skeleton className="h-72 w-full" />
          </PageShell>
        }
      >
        <Detail params={params} />
      </Suspense>
      <RequestTimeMetadata />
    </>
  )
}
