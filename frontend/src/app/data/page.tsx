import { Suspense } from "react"
import { DataPage } from "@/features/data/data-page"

export const metadata = { title: "Import & export" }

export default function Page() {
  return (
    <Suspense>
      <DataPage />
    </Suspense>
  )
}
