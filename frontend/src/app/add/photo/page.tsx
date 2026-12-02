import { PlannedPage } from "@/components/shell/planned-page"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Photograph a cover" }

export default function Page() {
  return (
    <RequireAuth>
      <PlannedPage eyebrow="Add" title="Photograph the cover" note="Cover photo, in-browser OCR and text lookup arrive with the add-wizard wave." />
    </RequireAuth>
  )
}
