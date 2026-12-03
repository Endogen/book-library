import { Suspense } from "react"
import { DEMO } from "@/demo/config"
import { bookParams } from "@/demo/dataset"
import { bookMetadata } from "@/features/book/book-metadata"
import { ReaderPage } from "@/features/reader/reader-page"

/** The static export (GitHub Pages demo) must name every id it renders; a server build renders them on demand. */
export const generateStaticParams = DEMO ? bookParams : undefined

export const generateMetadata = ({ params }: PageProps<"/books/[id]/read">) => bookMetadata("read", params)

async function Reader({ params }: { params: PageProps<"/books/[id]/read">["params"] }) {
  const { id } = await params
  return <ReaderPage id={id} />
}

/** The online reader. Covers the whole viewport (see ReaderFrame), so the app shell stays out of the way. */
export default function Page({ params }: PageProps<"/books/[id]/read">) {
  return (
    <Suspense>
      <Reader params={params} />
    </Suspense>
  )
}
