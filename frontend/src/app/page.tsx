import { CollectionServer, CollectionSkeleton } from "@/features/collection/collection-server"
import { Suspense } from "react"

export const metadata = { title: "The collection" }

/** `/` — server shell. Search params are request-time data, so they are read inside Suspense. */
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<CollectionSkeleton />}>
      <CollectionServer searchParams={searchParams} />
    </Suspense>
  )
}
