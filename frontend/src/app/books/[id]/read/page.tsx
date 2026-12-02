import { Suspense } from "react"
import { ReaderPage } from "@/features/reader/reader-page"

export const metadata = { title: "Reading" }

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
