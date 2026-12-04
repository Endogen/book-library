import { DEMO } from "@/demo/config"
import { CollectionStatic } from "@/features/collection"
import { CollectionServer, CollectionSkeleton } from "@/features/collection/server"
import { Suspense } from "@/components/suspense"

export const metadata = { title: "The collection" }

/** `/` — server shell. Search params are request-time data, so they are read inside Suspense. A static export (the demo) reads them in the browser instead. */
export default function Page({ searchParams }: PageProps<"/">) {
  return (
    <Suspense fallback={<CollectionSkeleton />}>
      {DEMO ? <CollectionStatic /> : <CollectionServer searchParams={searchParams} />}
    </Suspense>
  )
}
