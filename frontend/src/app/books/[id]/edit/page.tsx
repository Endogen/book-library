import { DEMO } from "@/demo/config"
import { bookParams } from "@/demo/dataset"
import { AddRoute } from "@/features/add"
import { RequestTimeMetadata, bookMetadata } from "@/features/book/server"
import { EditBook } from "@/features/book-form"

/** The static export (GitHub Pages demo) must name every id it renders; a server build renders them on demand. */
export const generateStaticParams = DEMO ? bookParams : undefined

export const generateMetadata = ({ params }: PageProps<"/books/[id]/edit">) => bookMetadata("edit", params)

async function Editor({ params }: { params: PageProps<"/books/[id]/edit">["params"] }) {
  const { id } = await params
  return <EditBook id={id} />
}

export default function Page({ params }: PageProps<"/books/[id]/edit">) {
  return (
    <>
      <AddRoute width="prose">
        <Editor params={params} />
      </AddRoute>
      <RequestTimeMetadata />
    </>
  )
}
