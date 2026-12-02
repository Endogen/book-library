import { AddRoute } from "@/features/add/add-route"
import { EditBook } from "@/features/book-form/edit-book"

export const metadata = { title: "Edit book" }

async function Editor({ params }: { params: PageProps<"/books/[id]/edit">["params"] }) {
  const { id } = await params
  return <EditBook id={id} />
}

export default function Page({ params }: PageProps<"/books/[id]/edit">) {
  return (
    <AddRoute width="prose">
      <Editor params={params} />
    </AddRoute>
  )
}
