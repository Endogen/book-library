import { PlannedPage } from "@/components/shell/planned-page"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Edit book" }

export default function Page() {
  return (
    <RequireAuth>
      <PlannedPage eyebrow="Owner" title="Edit book" note="The full edit form arrives with the book-detail wave." />
    </RequireAuth>
  )
}
