import { Suspense } from "@/components/suspense"
import { SettingsPage } from "@/features/settings"

export const metadata = { title: "Settings" }

/** The tab lives in `?tab=`; the client page reads it, so it renders inside Suspense. */
export default function Page() {
  return (
    <Suspense>
      <SettingsPage />
    </Suspense>
  )
}
