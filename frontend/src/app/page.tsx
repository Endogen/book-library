import { DEMO } from "@/demo/config"
import { CollectionStatic } from "@/features/collection/collection-static"
import { CollectionServer, CollectionSkeleton } from "@/features/collection/collection-server"
import { Suspense } from "react"

export const metadata = { title: "The collection" }

/** `/` — server shell. Search params are request-time data, so they are read inside Suspense. A static export (the demo) reads them in the browser instead. */
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<CollectionSkeleton />}>
      {DEMO ? <CollectionStatic /> : <CollectionServer searchParams={searchParams} />}
    </Suspense>
  )
}
