import { PlannedPage } from "@/components/shell/planned-page"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Scan a barcode" }

export default function Page() {
  return (
    <RequireAuth>
      <PlannedPage eyebrow="Add" title="Scan a barcode" note="Live camera scanning, provider comparison and duplicate warnings arrive with the add-wizard wave." />
    </RequireAuth>
  )
}
