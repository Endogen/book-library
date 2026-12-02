import { PlannedPage } from "@/components/shell/planned-page"
import { RequireAuth } from "@/features/auth/require-auth"

export const metadata = { title: "Settings" }

export default function Page() {
  return (
    <RequireAuth>
      <PlannedPage eyebrow="Owner" title="Settings" note="Providers, columns, API tokens, password and appearance arrive with the settings wave." />
    </RequireAuth>
  )
}
