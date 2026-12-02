import { Suspense } from "react"
import { BookModalRoute } from "@/features/book/book-modal-route"

type Params = Promise<{ id: string }>

async function Intercepted({ params }: { params: Params }) {
  const { id } = await params
  return <BookModalRoute id={id} />
}

/**
 * Intercepts soft navigations to /books/[id] (links from anywhere under the root layout)
 * and shows the preview over the current page. Hard navigation / refresh renders
 * app/books/[id]/page.tsx instead. WAVE 2: fill in `BookPreview`, keep this file thin.
 */
export default function Page({ params }: { params: Params }) {
  return (
    <Suspense>
      <Intercepted params={params} />
    </Suspense>
  )
}
