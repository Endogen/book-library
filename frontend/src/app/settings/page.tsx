import { Suspense } from "react"
import { SettingsPage } from "@/features/settings/settings-page"

export const metadata = { title: "Settings" }

/** The tab lives in `?tab=`; the client page reads it, so it renders inside Suspense. */
export default function Page() {
  return (
    <Suspense>
      <SettingsPage />
    </Suspense>
  )
}
