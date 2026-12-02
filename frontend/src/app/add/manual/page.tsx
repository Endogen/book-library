import { PlannedPage } from "@/components/shell/planned-page"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Add by hand" }

export default function Page() {
  return (
    <RequireAuth>
      <PlannedPage eyebrow="Add" title="Enter by hand" note="The full manual entry form arrives with the add-wizard wave." />
    </RequireAuth>
  )
}
